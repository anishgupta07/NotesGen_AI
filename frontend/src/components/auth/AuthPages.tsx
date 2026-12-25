import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, Check, Circle, Eye, EyeOff, Loader2, MailCheck, Moon, Sun } from 'lucide-react';
import { loginUser, registerUser, removeToken, requestReset, resetPassword } from '../../api';
import type { ThemeMode, User } from '../../types';
import StudyBuddy from './StudyBuddy';
import './auth.css';

type Props = {
  onSuccess: (user: User) => void;
  notice?: string;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
};
type Mode = 'login' | 'signup' | 'forgot' | 'reset' | 'sent';

const copy = {
  login: ['Welcome back', 'Log in to pick up where you left off.', 'Log in'],
  signup: ['Create your account', 'Turn lectures into structured notes.', 'Sign up'],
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

function AccountPage({ initial, onSuccess, notice, theme = 'dark', onToggleTheme }: Props & { initial: Mode }) {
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
    ['8–256 characters', [...password].length >= 8 && [...password].length <= 256],
    ['Uppercase', /\p{Uppercase}/u.test(password)],
    ['Lowercase', /\p{Lowercase}/u.test(password)],
    ['Digit', /\p{Nd}/u.test(password)],
    ['Symbol', /[\p{P}\p{S}]/u.test(password)],
  ];

  useEffect(() => {
    setInfo(notice);
  }, [notice]);

  function switchTo(next: Mode, message = '') {
    setMode(next);
    setInfo(message);
    setError('');
    setPassword('');
    setVisible(false);
    setEditing(false);
    if (next === 'signup') history.replaceState(null, '', '/signup');
    else if (next === 'login') history.replaceState(null, '', '/login');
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
    <main className="ng-account dot-grid">
      <div className="ambient-bg" aria-hidden="true">
        <div className="ambient-orb orb-1" />
        <div className="ambient-orb orb-2" />
        <div className="ambient-orb orb-3" />
      </div>

      {onToggleTheme && (
        <button
          type="button"
          onClick={onToggleTheme}
          title="Toggle Dark/Light Theme"
          aria-label="Toggle theme"
          className="fixed top-5 right-5 z-20 p-2.5 rounded-xl glass-panel border hairline hover:scale-105 transition text-[var(--text-body)] cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      )}

      <div className="relative z-10 w-full max-w-4xl">
        <div className="absolute -inset-6 bg-indigo-600/15 blur-3xl rounded-[40px] pointer-events-none" aria-hidden="true" />
        <div className="account-shell relative elevated-card">
          <StudyBuddy
            privateMode={editing || visible}
            mood={busy ? 'thinking' : error ? 'error' : mode === 'sent' ? 'sent' : mode === 'forgot' ? 'sending' : 'reading'}
          />
          <section className="account-panel bg-[var(--bg-surface)]">
            <div className="flex items-center gap-2.5 mb-6">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-[var(--accent)]">
                <BookOpen className="w-5 h-5" />
              </div>
              <span className="font-display font-bold text-lg tracking-tight">
                NotesGen <span className="text-[var(--accent)]">AI</span>
              </span>
            </div>

            {(mode === 'login' || mode === 'signup') && (
              <div className="grid grid-cols-2 p-1 rounded-xl border hairline bg-[var(--bg-subtle)] mb-6 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => switchTo('login')}
                  className={`py-1.5 rounded-lg transition cursor-pointer ${
                    mode === 'login' ? 'bg-indigo-500 text-white shadow-sm' : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchTo('signup')}
                  className={`py-1.5 rounded-lg transition cursor-pointer ${
                    mode === 'signup' ? 'bg-indigo-500 text-white shadow-sm' : 'text-[var(--text-body)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            )}

            <div key={mode} className="account-step">
              {mode === 'sent' && <MailCheck className="text-[var(--emerald)] mb-3" size={32} />}
              <h1 className="font-display font-bold text-2xl tracking-tight">{title}</h1>
              <p className="mt-1.5 text-sm leading-6 text-[var(--text-body)]">{description}</p>
              {info && !error && (
                <p role="status" className="mt-4 rounded-xl border hairline bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-primary)]">
                  {info}
                </p>
              )}
              {error && (
                <p role="alert" className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500 dark:text-rose-300">
                  {error}
                </p>
              )}
              {mode === 'reset' && !token ? (
                <p role="alert" className="mt-4 text-sm text-[var(--text-body)]">
                  Reopen the link from your email or request a new one.
                </p>
              ) : mode !== 'sent' && (
                <form onSubmit={submit} aria-busy={busy} className="mt-5 space-y-4">
                  {mode === 'signup' && (
                    <label className="block text-xs font-medium text-[var(--text-body)]">
                      Full name
                      <input name="name" autoComplete="name" required maxLength={80} placeholder="Your name" />
                    </label>
                  )}
                  {mode !== 'reset' && (
                    <label className="block text-xs font-medium text-[var(--text-body)]">
                      Email
                      <input
                        type="email"
                        name="email"
                        autoComplete="username"
                        required
                        maxLength={160}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </label>
                  )}
                  {mode !== 'forgot' && (
                    <>
                      <div>
                        <div className="flex justify-between items-center mb-1.5">
                          <label htmlFor="password" className="text-xs font-medium text-[var(--text-body)]">
                            {creating ? 'New password' : 'Password'}
                          </label>
                          {mode === 'login' && (
                            <button
                              className="account-link text-xs"
                              type="button"
                              disabled={busy}
                              onClick={() => switchTo('forgot')}
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative flex items-center">
                          <input
                            id="password"
                            name="password"
                            required
                            type={visible ? 'text' : 'password'}
                            autoComplete={creating ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            style={{ paddingRight: 44, marginTop: 0 }}
                            onFocus={() => setEditing(true)}
                            onBlur={() => setEditing(false)}
                          />
                          <button
                            type="button"
                            aria-label={visible ? 'Hide password' : 'Show password'}
                            onClick={() => setVisible(!visible)}
                            className="absolute right-3 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
                          >
                            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        {creating && (
                          <ul className="flex flex-wrap gap-x-4 gap-y-2 mt-3 text-[11px] font-mono">
                            {checks.map(([label, ok]) => (
                              <li
                                key={label}
                                data-met={ok}
                                className={`flex items-center gap-1 ${ok ? 'text-[var(--emerald)]' : 'text-[var(--text-muted)]'}`}
                              >
                                {ok ? <Check size={13} /> : <Circle size={11} />}
                                <span className="sr-only">{ok ? 'Met' : 'Required'}</span>
                                {label}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {creating && (
                        <label className="block text-xs font-medium text-[var(--text-body)]">
                          Confirm password
                          <input
                            name="confirm"
                            type={visible ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            placeholder="Re-enter password"
                            onFocus={() => setEditing(true)}
                            onBlur={() => setEditing(false)}
                          />
                        </label>
                      )}
                    </>
                  )}
                  <button disabled={busy} type="submit" className="account-submit ng-brand-gradient">
                    <span>{action}</span>
                    {busy ? <Loader2 className="animate-spin" size={16} /> : <ArrowRight size={16} />}
                  </button>
                </form>
              )}
              <div className="mt-6 text-center text-xs text-[var(--text-body)] space-y-2">
                {mode === 'login' ? (
                  <>
                    New to NotesGen?{' '}
                    <button type="button" className="account-link" onClick={() => switchTo('signup')}>
                      Sign up
                    </button>
                  </>
                ) : mode === 'signup' ? (
                  <>
                    Already have an account?{' '}
                    <button type="button" className="account-link" onClick={() => switchTo('login')}>
                      Log in
                    </button>
                  </>
                ) : (
                  <>
                    {(mode === 'reset' || mode === 'sent') && (
                      <p>
                        <button type="button" className="account-link" disabled={busy} onClick={() => switchTo('forgot')}>
                          Request another link
                        </button>
                      </p>
                    )}
                    <button type="button" className="account-link" disabled={busy} onClick={() => switchTo('login')}>
                      Back to login
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
