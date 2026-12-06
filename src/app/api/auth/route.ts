import {authSchema, isRecentRecovery, safeDestination} from '@/lib/auth-flow';
import {session} from '@/lib/db';
import {claimCaptchaToken, protect, verifyTurnstile} from '@/lib/rate-limit';
import {guard, json, failure, readJson} from '@/lib/security';

function origin(req: Request) {
  return new URL(process.env.NEXT_PUBLIC_SITE_URL || req.url).origin;
}

function authError(code: string, message: string, status = 400) {
  return json({error: {code, message}}, status);
}

function providerFailure(error: {code?: string; status?: number} | null) {
  if (error?.status === 429 || error?.code?.startsWith('over_')) throw new Error('RATE_LIMIT');
  if (error?.code === 'captcha_failed') return authError('CAPTCHA_INVALID', 'The security check expired or failed. Please try again.', 403);
  if (error && error.status && error.status >= 500) throw new Error('AUTH_UNAVAILABLE');
  return null;
}

export async function POST(req: Request) {
  try {
    guard(req);
    const input = authSchema.parse(await readJson(req, 8192));
    const db = await session();
    if (!db) throw new Error('AUTH_UNAVAILABLE');
    const destination = safeDestination('destination' in input ? input.destination : undefined, '/');
    const callback = new URL('/auth/callback', origin(req));
    callback.searchParams.set('next', destination);
    const subject = 'email' in input ? input.email : undefined;
    if (input.action === 'oauth') {
      await protect(req, 'oauth', {token: input.captcha});
      const {data, error} = await db.auth.signInWithOAuth({
        provider: 'google', options: {redirectTo: callback.toString(), skipBrowserRedirect: true},
      });
      if (error || !data.url) return authError('GOOGLE_UNAVAILABLE', 'Google sign-in could not start. Try again or use email.', 503);
      return json({redirect: data.url});
    }
    if (input.action === 'update') {
      const {data, error} = await db.auth.getClaims();
      if (error || !isRecentRecovery(data?.claims)) {
        return authError('RECOVERY_EXPIRED', 'This recovery session expired. Request a new reset email.', 401);
      }
      const result = await db.auth.updateUser({password: input.password});
      if (result.error) return providerFailure(result.error) ??
        authError('PASSWORD_REJECTED', 'Choose a new password that meets the password requirements.');
      const logout = await db.auth.signOut({scope: 'global'});
      if (logout.error) await db.auth.signOut({scope: 'local'});
      return json({message: 'Password updated. Log in with your new password.', destination});
    }
    if (input.action === 'resend') {
      await protect(req, 'verification-resend-minute', {subject});
      await protect(req, 'verification-resend-hour', {subject});
    } else {
      await protect(req, input.action, {subject});
    }
    if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) throw new Error('AUTH_UNAVAILABLE');
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !input.captcha) {
      return json({error: {code: 'CAPTCHA_REQUIRED', message: 'Complete the security check to continue.', action: input.action}}, 403);
    }
    if (input.captcha) {
      if (input.action === 'verify') await verifyTurnstile(req, input.captcha, 'verify');
      else await claimCaptchaToken(req, input.captcha, input.action);
    }
    const options = {captchaToken: input.captcha};
    const verified = 'If this address needs verification, check your inbox for a confirmation link or a six-digit code.';
    switch (input.action) {
      case 'login': {
        const {data, error} = await db.auth.signInWithPassword({email: input.email, password: input.password, options});
        if (error || !data.user?.email_confirmed_at || data.user.is_anonymous) {
          if (data.session) await db.auth.signOut({scope: 'local'});
          return providerFailure(error) ?? authError('LOGIN_FAILED', 'Unable to log in. Check your credentials and verify your email.');
        }
        return json({destination});
      }
      case 'register': {
        const {data, error} = await db.auth.signUp({
          email: input.email, password: input.password, options: {...options, emailRedirectTo: callback.toString()},
        });
        const failureResponse = providerFailure(error);
        if (failureResponse) return failureResponse;
        if (data.session) {
          await db.auth.signOut({scope: 'local'});
          throw new Error('AUTH_UNAVAILABLE');
        }
        if (error?.code === 'weak_password') return authError('PASSWORD_REJECTED', 'Choose a stronger password.');
        return json({message: verified});
      }
      case 'verify': {
        const {data, error} = await db.auth.verifyOtp({email: input.email, token: input.code, type: 'email'});
        if (error || !data.user?.email_confirmed_at || !data.session || data.user.is_anonymous) {
          return providerFailure(error) ?? authError('CODE_INVALID', 'This code is incorrect, expired, or already used. Check your latest email or request another code.');
        }
        return json({destination});
      }
      case 'resend': {
        const {error} = await db.auth.resend({
          type: 'signup', email: input.email, options: {...options, emailRedirectTo: callback.toString()},
        });
        return providerFailure(error) ?? json({message: verified});
      }
      case 'recover': {
        const {error} = await db.auth.resetPasswordForEmail(input.email, {...options, redirectTo: callback.toString()});
        return providerFailure(error) ?? json({message: 'If this address can receive a reset link, check your inbox for the next step.'});
      }
    }
  } catch (error) { return failure(error); }
}

export async function DELETE(req: Request) {
  try {
    guard(req);
    const db = await session();
    if (db) {
      const {error} = await db.auth.signOut({scope: 'local'});
      if (error) throw new Error('AUTH_UNAVAILABLE');
    }
    return json({signedOut: true});
  } catch (error) { return failure(error); }
}
