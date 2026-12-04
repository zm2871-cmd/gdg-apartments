import {useEffect, useRef, useState, type FormEvent} from 'react';
import {LoaderCircle} from 'lucide-react';
import {AuthDivider, AuthField, AuthHeading, AuthStatus, GoogleButton} from './AuthUI';
import {Link} from 'react-router-dom';
import {useAuth} from '../app/AuthContext';
import {ServiceError} from '../services/contracts';
import {maxPasswordBytes, minPasswordLength, passwordBytes, safeDestination} from '../../../src/lib/auth-flow';
import Turnstile, {turnstileSiteKey} from './Turnstile';

export type AuthMode = 'login' | 'register' | 'verify' | 'recover' | 'update';
const titles: Record<AuthMode, string> = {
  login: 'Welcome back', register: 'Create your account', verify: 'Verify your email',
  recover: 'Reset your password', update: 'Choose a new password',
};

export default function CookieAccessForm({initialMode = 'login', destination, failed, onSuccess}: {
  initialMode?: AuthMode; destination: string; failed?: boolean; onSuccess?: (path: string) => void;
}) {
  const {cookieAuth} = useAuth();
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [failedStatus, setFailedStatus] = useState(!!failed);
  const [status, setStatus] = useState(failed ? 'Sign-in could not finish. Try again or use email.' : '');
  const [pending, setPending] = useState<AuthMode | 'resend' | 'oauth' | null>(null);
  const inFlight = useRef(false);
  const busy = pending !== null;
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [resendCaptcha, setResendCaptcha] = useState<string | null>(null);
  const [oauthCaptcha, setOauthCaptcha] = useState<string | null>(null);
  const [challenge, setChallenge] = useState('');
  const [nonce, setNonce] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const needsPassword = mode === 'login' || mode === 'register' || mode === 'update';
  const newPassword = mode === 'register' || mode === 'update';
  const hasCaptcha = !!turnstileSiteKey;
  const [clock, setClock] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((resendAt - clock) / 1000));
  const strength = !password ? 0 : password.length < minPasswordLength ? 1 : password.length < 16 ? 2 : 3;
  const credentials = mode === 'login' || mode === 'register';
  const emailVisible = mode !== 'update' && (mode !== 'verify' || !email || editingEmail);
  const descriptions: Record<AuthMode, string> = {
    login: 'Log in to return to your saved properties and preferences.',
    register: 'Save properties and sync your preferences across devices.',
    verify: email && !editingEmail ? 'Enter the six-digit code sent to ' + email + '.' : 'Enter your email address and the six-digit code from your inbox.',
    recover: 'We’ll email you a secure link to reset your password.',
    update: 'Choose a new password for your Hearthstone Hub account.',
  };
  const switchUrl = (path: string) => path + '?' + new URLSearchParams({next: destination});
  useEffect(() => {
    if (mode !== 'verify' || !resendAt) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= resendAt) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [mode, resendAt]);

  function startCountdown(seconds = 60) {
    const now = Date.now();
    setClock(now);
    setResendAt(now + seconds * 1000);
  }

  function changeMode(value: AuthMode, message = '') {
    setMode(value);
    setEditingEmail(false);
    setFailedStatus(false);
    setPassword('');
    setConfirmation('');
    setCode('');
    setCaptcha(null);
    setResendCaptcha(null);
    setOauthCaptcha(null);
    setChallenge('');
    setStatus(message);
  }

  async function send(action: AuthMode | 'resend' | 'oauth') {
    if (inFlight.current) return;
    setFailedStatus(false);
    if (action === 'resend' && Date.now() < resendAt) {
      setStatus('Wait a minute after your last code before resending.');
      return;
    }
    if (newPassword && action === mode && passwordBytes(password) > maxPasswordBytes) {
      setFailedStatus(true);
      setStatus('Use 72 bytes or fewer. Some characters use more than one byte.');
      return;
    }
    if (newPassword && action === mode && password !== confirmation) {
      setFailedStatus(true);
      setStatus('Passwords must match.');
      return;
    }
    const requestCaptcha = action === 'oauth' ? oauthCaptcha : action === 'resend' ? resendCaptcha : captcha;
    inFlight.current = true;
    setPending(action);
    setStatus('');
    try {
      if (!cookieAuth) throw new Error('Account service is unavailable.');
      const result = await cookieAuth.authOperation({action, email, ...(action === mode && needsPassword ? {password, confirmation} : {}),
        ...(action === 'verify' ? {code} : {}), destination, captcha: requestCaptcha || undefined});
      if (result.redirect && action === 'oauth') {
        location.assign(result.redirect);
      } else if (action === 'register') {
        startCountdown();
        changeMode('verify', result.message);
      } else if (action === 'update') {
        changeMode('login', result.message);
      } else if (result.destination) {
        const path = safeDestination(result.destination, '/');
        if (onSuccess) onSuccess(path);
        else location.assign(path);
      } else {
        if (action === 'resend') { startCountdown(); setEditingEmail(false); setCode(''); }
        setStatus(result.message || 'Request complete.');
      }
    } catch (error) {
      setFailedStatus(true);
      if (action === 'resend' && error instanceof ServiceError && Number(error.retryAfter) > 0) startCountdown(Number(error.retryAfter));
      if (error instanceof ServiceError && error.status === 403 && (error.action || requestCaptcha)) setChallenge(error.action || action);
      setStatus(error instanceof ServiceError && error.retryAfter
        ? `Too many attempts. Try again in ${error.retryAfter} seconds.`
        : error instanceof Error ? error.message : 'The account service is temporarily unavailable. Try again.');
    } finally {
      setNonce(n => n + 1);
      setCaptcha(null);
      setResendCaptcha(null);
      setOauthCaptcha(null);
      inFlight.current = false;
      setPending(null);
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void send(mode); }

  const submitLabels: Record<AuthMode, string> = {
    login: 'Log in', register: 'Create account', verify: 'Verify code', recover: 'Send reset link', update: 'Update password',
  };
  const showResendChallenge = hasCaptcha || challenge === 'resend';
  const resend = <button className="auth-link" type="button" disabled={busy || remaining > 0 || !email.includes('@') || (showResendChallenge && !resendCaptcha)}
    onClick={() => void send('resend')}>{pending === 'resend' ? 'Sending…' : remaining ? `Resend code in ${remaining}s` : 'Resend code'}</button>;

  return <>
    <AuthHeading title={titles[mode]} description={descriptions[mode]} />
    {credentials && <>
      <GoogleButton pending={pending === 'oauth'} disabled={busy || (challenge === 'oauth' && !oauthCaptcha)}
        onClick={() => void send('oauth')}>{pending === 'oauth' ? 'Opening Google…' : 'Continue with Google'}</GoogleButton>
      {challenge === 'oauth' && <Turnstile key={'oauth-' + nonce} action="oauth" onToken={setOauthCaptcha} />}
      <AuthDivider />
    </>}
    <form className="auth-form" onSubmit={submit}>
      {emailVisible && <AuthField key="email" label="Email address" name="email" type="email" required maxLength={254}
        autoComplete={credentials ? 'username' : 'email'} placeholder="you@example.com" value={email} disabled={busy}
        autoFocus={mode === 'verify' || editingEmail} onChange={event => setEmail(event.target.value)} />}
      {needsPassword && <AuthField key={mode} label={mode === 'update' ? 'New password' : 'Password'} name="password" password required
        autoComplete={newPassword ? 'new-password' : 'current-password'} placeholder={newPassword ? 'At least 12 characters' : 'Enter your password'}
        minLength={newPassword ? minPasswordLength : undefined} maxLength={newPassword ? maxPasswordBytes : 256}
        aria-describedby={newPassword ? 'auth-password-strength' : undefined} value={password} disabled={busy}
        trailing={mode === 'login' && <button type="button" className="auth-link" disabled={busy} onClick={() => changeMode('recover')}>Forgot password?</button>}
        onChange={event => setPassword(event.target.value)} />}
      {newPassword && <>
        <div className="auth-strength" id="auth-password-strength">
          <div className="auth-strength-bar" data-level={strength} aria-hidden="true">
            {[1, 2, 3].map(level => <span key={level} className={level <= strength ? 'active' : undefined} />)}
          </div>
          <span className="auth-help" aria-live="polite">{['Use 12 or more characters', 'Too short · 12 characters minimum', 'Meets length requirement', 'Good length'][strength]}</span>
        </div>
        <AuthField label="Confirm password" name="confirmation" password autoComplete="new-password" required maxLength={maxPasswordBytes}
          placeholder="Enter your password again" disabled={busy} value={confirmation}
          aria-invalid={!!confirmation && confirmation !== password && failedStatus}
          onChange={event => setConfirmation(event.target.value)} />
      </>}
      {mode === 'verify' && <AuthField key="code" label="Six-digit verification code" name="code" className="auth-code"
        required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" placeholder="000000"
        autoFocus={!emailVisible} disabled={busy} value={code} aria-invalid={failedStatus && !!code}
        onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))} />}
      {(hasCaptcha || challenge === mode) && mode !== 'update' && <Turnstile key={mode + nonce} action={mode} onToken={setCaptcha} />}
      <button className="button primary" disabled={busy || ((hasCaptcha || challenge === mode) && mode !== 'update' && !captcha)} aria-busy={pending === mode || undefined}>
        {pending === mode && <LoaderCircle size={17} className="auth-spinner" aria-hidden="true" />}
        {pending === mode ? (mode === 'verify' ? 'Checking code…' : 'Please wait…') : submitLabels[mode]}
      </button>
    </form>
    <AuthStatus error={failedStatus ? status : undefined} message={!failedStatus ? status : undefined} />
    <div className="auth-links">
      {mode === 'login' && <>
        <p>Don’t have an account? <Link className="auth-link" to={switchUrl('/signup')}>Sign up</Link></p>
        <details className="auth-context"><summary>Already have a verification code?</summary>
          <button type="button" className="auth-link" disabled={busy} onClick={() => changeMode('verify')}>Enter verification code</button>
        </details>
      </>}
      {mode === 'register' && <p>Already have an account? <Link className="auth-link" to={switchUrl('/login')}>Log in</Link></p>}
      {mode === 'verify' && <>
        {showResendChallenge && remaining === 0 ? <details className="auth-context" open={challenge === 'resend' || undefined}>
          <summary>Request another code</summary><Turnstile key={'resend-' + nonce} action="resend" onToken={setResendCaptcha} />{resend}
        </details> : resend}
        {email && !editingEmail && <button type="button" className="auth-link" disabled={busy} onClick={() => {
          if (initialMode === 'register') changeMode('register');
          setEditingEmail(true); setCode(''); setStatus('');
        }}>Change email</button>}
      </>}
      {(mode === 'recover' || mode === 'verify') && <button type="button" className="auth-link" disabled={busy}
        onClick={() => initialMode === 'register' ? location.assign(switchUrl('/login')) : changeMode('login')}>Back to login</button>}
      <Link to={safeDestination(destination, '/')} className="auth-link">Continue as guest</Link>
    </div>
  </>;
}
