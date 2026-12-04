import {useId, useState, type ComponentProps, type ReactNode} from 'react'
import {Eye, EyeOff, LoaderCircle} from 'lucide-react'
import googleIcon from '../assets/google-g.png'
import '../styles/auth.css'

export function AuthHeading({title, description, id}: {title: string; description: string; id?: string}) {
  return <header className="auth-heading"><h1 id={id}>{title}</h1><p>{description}</p></header>
}

export function AuthField({label, trailing, password = false, ...input}: ComponentProps<'input'> & {
  label: string; trailing?: ReactNode; password?: boolean
}) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return <div className="auth-field">
    <div className="auth-label-row"><label htmlFor={id}>{label}</label>{trailing}</div>
    <div className={password ? 'auth-input-wrap has-toggle' : 'auth-input-wrap'}>
      <input {...input} id={id} className={'auth-input' + (input.className ? ' ' + input.className : '')}
        type={password ? (visible ? 'text' : 'password') : input.type} />
      {password && <button type="button" className="auth-visibility" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
        disabled={input.disabled} onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
      </button>}
    </div>
  </div>
}

export function GoogleButton({pending, children = 'Continue with Google', ...props}: ComponentProps<'button'> & {pending?: boolean}) {
  return <button {...props} type="button" className="button auth-google" aria-busy={pending || undefined}>
    <img src={googleIcon} width="18" height="18" alt="" />
    {children}
    {pending && <LoaderCircle size={14} className="auth-spinner auth-google-progress" aria-hidden="true" />}
  </button>
}

export function AuthDivider() { return <div className="auth-divider">or</div> }

export function AuthStatus({error, message}: {error?: string; message?: string}) {
  return <><div role="alert" className="auth-feedback is-error">{error}</div><div role="status" className="auth-feedback">{message}</div></>
}
