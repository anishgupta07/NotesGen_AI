import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, Check, Circle, Eye, EyeOff, Loader2, MailCheck } from 'lucide-react';
import { loginUser, registerUser, removeToken, requestReset, resetPassword } from '../../api';
import type { User } from '../../types';
import StudyBuddy from './StudyBuddy';
import './auth.css';

type Props = { onSuccess: (user: User) => void; notice?: string };
type Mode = 'login' | 'signup' | 'forgot' | 'reset' | 'sent';

const copy = {
  login: ['Welcome back', 'Log in to pick up where you left off.', 'Log in'],
  signup: ['Create your account', 'Keep your lectures, notes and progress together.', 'Sign up'],
  forgot: ['Forgot your password?', 'Enter your account email to request a reset link.', 'Send reset link'],
  reset: ['Choose a new password', 'This will sign you out on all devices.', 'Update password'],
  sent: ['Check your inbox', 'If this email belongs to an account, you’ll receive a link that expires in 15 minutes. Check your spam folder too.', ''],
};

export function LoginPage(props: Props) {
  return <AccountPage {...props} initial={location.pathname === '/reset-password' ? 'reset' : 'login'} />;
}

export function SignupPage(props: Props) {
  return <AccountPage {...props} initial="signup" />;
}

function AccountPage({ initial, onSuccess, notice }: Props & { initial: Mode }) {
  const [mode, setMode] = useState(initial);
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token'));
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState(notice);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const creating = mode === 'signup' || mode === 'reset';
  const [title, description, action] = copy[mode];
  const checks: [string, boolean][] = [
    ['12–256 characters', [...password].length >= 12 && [...password].length <= 256],
    ['Uppercase', /\p{Uppercase}/u.test(password)],
    ['Lowercase', /\p{Lowercase}/u.test(password)],
    ['Digit', /\p{Nd}/u.test(password)],
    ['Symbol', /[\p{P}\p{S}]/u.test(password)],
  ];

  useEffect(() => {
    if (initial === 'reset') history.replaceState(null, '', '/reset-password');
  }, [initial]);

  function switchTo(next: Mode, message = '') {
    setMode(next);
    setInfo(message);
    setError('');
    setPassword('');
    setVisible(false);
    setEditing(false);
    history.replaceState(null, '', '/login');
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const name = String(data.get('name') || '').trim();
    if (mode === 'signup' && !name) return setError('Please enter your name.');
    if (creating && checks.some(([, ok]) => !ok)) return setError('Complete all password requirements.');
    if (creating && data.get('confirm') !== password) return setError('Passwords do not match.');
    setBusy(true);
    setError('');
    try {
      if (mode === 'forgot') {
        await requestReset(email.trim());
        switchTo('sent');
      } else if (mode === 'reset') {
        const result = await resetPassword(token || '', password);
        removeToken();
        switchTo('login', result.message);
      } else {
        const result = mode === 'signup'
          ? await registerUser(name, email.trim(), password)
          : await loginUser(email.trim(), password);
        onSuccess(result.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="ng-account">
      <div className="account-shell">
        <StudyBuddy privateMode={editing || visible}
          mood={busy ? 'thinking' : error ? 'error' : mode === 'sent' ? 'sent' : mode === 'forgot' ? 'sending' : 'reading'} />
        <section className="account-panel">
          <div className="flex items-center gap-2 font-bold text-lg"><BookOpen className="text-[var(--ng-accent)]" />NotesGen AI</div>
          <div key={mode} className="account-step">
            {mode === 'sent' && <MailCheck className="text-[var(--ng-learning)] mb-3" size={32} />}
            <h1 className="font-serif font-bold text-3xl tracking-tight">{title}</h1>
            <p className="mt-2 leading-6 text-[var(--ng-muted)]">{description}</p>
            {info && !error && <p role="status" className="mt-4 rounded-xl bg-[var(--ng-surface-alt)] p-3">{info}</p>}
            {error && <p role="alert" className="mt-4 text-red-700 dark:text-red-300">{error}</p>}
            {mode === 'reset' && !token ? <p role="alert" className="mt-4">Reopen the link from your email or request a new one.</p>
              : mode !== 'sent' && <form onSubmit={submit} aria-busy={busy} className="mt-6 space-y-4 font-medium">
                {mode === 'signup' && <label className="block">Full name
                  <input name="name" autoComplete="name" required maxLength={80} />
                </label>}
                {mode !== 'reset' && <label className="block">Email
                  <input type="email" name="email" autoComplete="username" required maxLength={160}
                    value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
                </label>}
                {mode !== 'forgot' && <>
                  <div>
                    <div className="flex justify-between items-center">
                      <label htmlFor="password">{creating ? 'New password' : 'Password'}</label>
                      {mode === 'login' && <button className="account-link" type="button" disabled={busy}
                        onClick={() => switchTo('forgot')}>Forgot password?</button>}
                    </div>
                    <div className="relative">
                      <input id="password" name="password" required type={visible ? 'text' : 'password'}
                        autoComplete={creating ? 'new-password' : 'current-password'} value={password}
                        onChange={e => setPassword(e.target.value)} style={{ paddingRight: 48 }}
                        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} />
                      <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                        onClick={() => setVisible(!visible)} className="absolute inset-y-0 right-0 px-4 text-[var(--ng-muted)]">
                        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    {creating && <ul className="flex flex-wrap gap-x-4 gap-y-2 mt-3 text-xs">
                      {checks.map(([label, ok]) => <li key={label} data-met={ok} className={'flex items-center gap-1 ' + (ok ? 'text-[var(--ng-learning)]' : 'text-[var(--ng-muted)]')}>
                        {ok ? <Check size={14} /> : <Circle size={12} />}<span className="sr-only">{ok ? 'Met' : 'Required'}</span>{label}
                      </li>)}
                    </ul>}
                  </div>
                  {creating && <label className="block">Confirm password
                    <input name="confirm" type={visible ? 'text' : 'password'} autoComplete="new-password" required
                      onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} />
                  </label>}
                </>}
                <button disabled={busy} type="submit" className="account-submit">
                  {action} {busy ? <Loader2 className="animate-spin" size={18} /> : <ArrowRight size={18} />}
                </button>
              </form>}
            <div className="mt-6 text-center space-y-3">
              {mode === 'login' ? <>New to NotesGen? <a className="account-link" href="/signup">Sign up</a></>
                : mode === 'signup' ? <>Already have an account? <a className="account-link" href="/login">Log in</a></>
                : <>
                  {(mode === 'reset' || mode === 'sent') && <p><button className="account-link" disabled={busy} onClick={() => switchTo('forgot')}>Request another link</button></p>}
                  <button className="account-link" disabled={busy} onClick={() => switchTo('login')}>Back to login</button>
                </>}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
