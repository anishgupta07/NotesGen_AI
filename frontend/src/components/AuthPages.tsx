import { useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, Eye, EyeOff, Loader2 } from 'lucide-react';
import { loginUser, registerUser } from '../api';
import type { User } from '../types';

type Props = { onSuccess: (user: User) => void; notice?: string };

export function LoginPage(props: Props) {
  return <AccountPage {...props} signup={false} />;
}

export function SignupPage(props: Props) {
  return <AccountPage {...props} signup />;
}

function AccountPage({ signup, onSuccess, notice }: Props & { signup: boolean }) {
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const field = 'mt-2 block w-full rounded-xl border border-[var(--ng-border)] bg-[var(--ng-bg)] px-4 py-3 text-base font-normal outline-none focus:ring-2 focus:ring-[var(--ng-accent)]';
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    const name = String(data.get('name') || '').trim();
    if (signup && !name) return setError('Please enter your name.');
    setBusy(true);
    setError('');
    try {
      const response = signup ? await registerUser(name, email, password) : await loginUser(email, password);
      onSuccess(response.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--ng-surface-alt)] px-5 py-10 text-[var(--ng-text)]">
      <div className="w-full max-w-md">
        <div className="mb-7 flex items-center justify-center gap-3 font-serif text-2xl font-bold">
          <span className="rounded-xl bg-[var(--ng-button)] p-2.5 text-white"><BookOpen size={22} /></span> NotesGen AI
        </div>
        <div className="rounded-3xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-7 shadow-sm sm:p-9">
          <h1 className="font-serif text-3xl font-semibold">{signup ? 'Create your account' : 'Welcome back'}</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--ng-muted)]">
            {signup ? 'Save your lectures, notes and study progress.' : 'Log in to continue studying from your library.'}
          </p>
          {(error || notice) && <p role="alert" className="mt-4 rounded-xl bg-[var(--ng-surface-alt)] p-3 text-sm">{error || notice}</p>}
          <form onSubmit={submit} className="mt-6 space-y-5 text-sm font-medium">
            {signup && <label className="block">Full name
              <input name="name" autoComplete="name" required maxLength={80} className={field} />
            </label>}
            <label className="block">Email
              <input type="email" name="email" autoComplete="username" required maxLength={160} className={field} />
            </label>
            <div>
              <label htmlFor="password">Password</label>
              <div className="relative">
                <input id="password" name="password" required type={visible ? 'text' : 'password'}
                  autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 6 : undefined}
                  maxLength={256} className={field + ' pr-12'} />
                <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)} className="absolute inset-y-0 right-0 px-4 text-[var(--ng-muted)]">
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {signup && <p className="mt-2 text-xs font-normal text-[var(--ng-muted)]">Use at least 6 characters.</p>}
            </div>
            <button disabled={busy} type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--ng-button)] py-3 font-semibold text-white hover:bg-[var(--ng-accent-hover)] disabled:opacity-60">
              {signup ? 'Sign up' : 'Log in'} {busy ? <Loader2 className="animate-spin" size={17} /> : <ArrowRight size={17} />}
            </button>
          </form>
          <p className="mt-6 text-center text-sm">
            {signup ? 'Already have an account? ' : 'New to NotesGen? '}
            <a className="font-semibold text-[var(--ng-accent)] hover:underline" href={signup ? '/login' : '/signup'}>
              {signup ? 'Log in' : 'Sign up'}
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
