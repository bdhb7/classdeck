import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Link, Navigate, useNavigate } from 'react-router';
import { useAccountRecovery, useAuthAction, useAuthStatus, useMe, useResetInfo, useSignupCode } from '../api/hooks';
import { Logo, ThemeToggle } from '../components/Layout';
import { Alert, Button, Field, Input } from '../components/ui';
import { ClipboardPaste, Heart, MonitorPlay, Share2 } from 'lucide-react';

const FEATURES = [
  { icon: ClipboardPaste, title: 'Paste your lesson' },
  { icon: MonitorPlay, title: 'Present on the TV' },
  { icon: Share2, title: 'Share with your team' },
];
const TAGLINE = 'Your lessons ready for your students';

/** A tiny "lesson on a TV" drawn with CSS, so the welcome panel needs no image files. */
function MiniSlide() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[15.3rem]">
      <div className="rounded-2xl bg-white/95 p-2 shadow-2xl shadow-pink-900/30 ring-1 ring-white/60">
        <div className="aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-amber-100 via-pink-100 to-rose-200 p-3">
          <div className="flex h-full flex-col items-center justify-center gap-1.5">
            <span className="text-4xl leading-none">🦒</span>
            <span className="text-lg font-bold text-rose-900">giraffe</span>
            <span className="h-1.5 w-24 rounded-full bg-rose-300/70" />
            <div className="mt-1 flex gap-1.5">
              <span className="h-2 w-6 rounded-full bg-rose-700/80" />
              <span className="h-2 w-2 rounded-full bg-rose-700/30" />
              <span className="h-2 w-2 rounded-full bg-rose-700/30" />
            </div>
          </div>
        </div>
      </div>
      <div className="mx-auto h-3 w-24 rounded-b-lg bg-white/70" />
      <div className="mx-auto h-1.5 w-36 rounded-full bg-white/50" />
    </div>
  );
}

function AuthFooter() {
  return (
    <footer className="px-4 pt-4 pb-5 text-center text-sm text-muted">
      <p>© {new Date().getFullYear()} ClassDeck. All rights reserved.</p>
      <p className="mt-1 inline-flex items-center gap-1.5">
        From Hien with <Heart className="size-4 fill-brand text-brand" aria-label="love" />
      </p>
    </footer>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <ThemeToggle />
      </div>
      <main className="flex flex-1 items-center justify-center px-4 py-2">
        {/* On wide screens the card is ~10% more compact than the default sizes (text stays the same) so it fits HD laptops. */}
        <div className="grid w-full max-w-[57.6rem] overflow-hidden rounded-3xl border border-border bg-surface shadow-sm lg:grid-cols-[1.1fr_1fr]">
          {/* Welcome panel: only on wide screens, so phones go straight to the form. */}
          <section
            aria-label="About ClassDeck"
            className="hidden flex-col justify-between gap-5 bg-gradient-to-br from-pink-200 via-pink-100 to-rose-100 p-7 text-rose-950 lg:flex dark:from-[#4a1d3a] dark:via-[#3a1830] dark:to-[#2a1424] dark:text-pink-50"
          >
            <h2 className="text-[1.7rem] leading-tight font-bold">{TAGLINE}</h2>
            <MiniSlide />
            <ul className="space-y-2.5">
              {FEATURES.map(({ icon: Icon, title: t }) => (
                <li key={t} className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/70 text-brand shadow-sm dark:bg-white/10 dark:text-pink-200">
                    <Icon className="size-5" />
                  </span>
                  <span className="text-lg font-semibold">{t}</span>
                </li>
              ))}
            </ul>
          </section>
          <div className="p-6 sm:p-10 lg:p-9 lg:[&_button[type=submit]]:h-12.5 lg:[&_form]:space-y-3.5 lg:[&_input]:h-10">
            {/* On narrow screens the welcome panel is hidden; show the app name instead, as large as the title. */}
            <p className="mb-4 text-center font-brand text-3xl font-semibold text-brand lg:hidden" aria-hidden>
              ClassDeck
            </p>
            <h1 className="text-2xl font-bold">{title}</h1>
            {subtitle && <p className="mt-1.5 text-muted">{subtitle}</p>}
            <div className="mt-6 lg:mt-5">{children}</div>
          </div>
        </div>
      </main>
      <AuthFooter />
    </div>
  );
}

export function LoginPage() {
  const { data: me } = useMe();
  const status = useAuthStatus();
  const login = useAuthAction('login');
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (me) return <Navigate to="/" replace />;
  if (status.data?.needsSetup) return <Navigate to="/register" replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate('/') });
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your lesson library.">
      <form onSubmit={submit} className="space-y-4">
        {login.error && <Alert>{login.error.message}</Alert>}
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        <Field
          label="Password"
          hint={
            <Link to="/forgot" className="font-semibold text-brand hover:underline">
              Forgot your password?
            </Link>
          }
        >
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      {status.data?.registrationOpen && (
        <p className="mt-6 text-center text-sm text-muted">
          New here?{' '}
          <Link to="/register" className="font-semibold text-brand hover:underline">
            Create an account
          </Link>
        </p>
      )}
    </AuthShell>
  );
}

export function RegisterPage() {
  const { data: me } = useMe();
  const status = useAuthStatus();
  const register = useAuthAction('register');
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  // Step 2 (when email confirmation is on): the address the code went to and when a new code may be asked for.
  const [pending, setPending] = useState<{ email: string; resendAfter: number } | null>(null);

  if (me) return <Navigate to="/" replace />;
  const setup = status.data?.needsSetup;

  if (status.data && !status.data.registrationOpen) {
    return (
      <AuthShell title="Sign-up is closed">
        <p className="text-muted">Ask your administrator to create an account for you. You’ll get an email with a link to choose your password.</p>
        <Link to="/login" className="mt-6 inline-block font-semibold text-brand hover:underline">
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  if (pending) {
    return <VerifyEmailStep email={pending.email} resendAfter={pending.resendAfter} onBack={() => setPending(null)} />;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate(form, {
      onSuccess: (r) => {
        const res = r as { verify?: boolean; email?: string; resendAfter?: number };
        if (res.verify) setPending({ email: res.email!, resendAfter: res.resendAfter! });
        else navigate('/');
      },
    });
  };

  return (
    <AuthShell
      title={setup ? 'Set up ClassDeck' : 'Create your account'}
      subtitle={setup ? 'This first account will be the administrator.' : 'Store and present your HTML lessons.'}
    >
      <form onSubmit={submit} className="space-y-4">
        {register.error && <Alert>{register.error.message}</Alert>}
        <Field label="Your name">
          <Input autoComplete="name" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Email" hint={!setup && status.data?.emailVerification ? 'We’ll send a 6-digit code to this address to confirm it.' : undefined}>
          <Input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <Input
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={register.isPending}>
          {register.isPending ? 'Creating…' : 'Create account'}
        </Button>
      </form>
      {!setup && (
        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-brand hover:underline">
            Sign in
          </Link>
        </p>
      )}
    </AuthShell>
  );
}

/** Sign-up step 2: type (or paste) the 6-digit code from the email. */
function VerifyEmailStep({ email, resendAfter, onBack }: { email: string; resendAfter: number; onBack: () => void }) {
  const { verify, resend } = useSignupCode();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [nextResend, setNextResend] = useState(resendAfter);
  const [now, setNow] = useState(() => Date.now());
  const [resent, setResent] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const wait = Math.max(0, Math.ceil((nextResend - now) / 1000));

  const submit = (value: string) => {
    if (value.length === 6 && !verify.isPending) verify.mutate({ email, code: value }, { onSuccess: () => navigate('/', { replace: true }) });
  };

  return (
    <AuthShell title="Check your email" subtitle={`We sent a 6-digit code to ${email}.`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
        className="space-y-4"
      >
        {verify.error && <Alert>{verify.error.message}</Alert>}
        {resent && !verify.error && <Alert kind="info">A new code is on its way.</Alert>}
        {resend.error && <Alert>{resend.error.message}</Alert>}
        <Field label="Verification code" hint="The code works for 10 minutes. Can’t find the email? Look in your spam folder.">
          <Input
            autoFocus
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            // No maxLength: it would cut a pasted "Your code: 123 456" before the digits are picked out.
            value={code}
            onChange={(e) => {
              // Accept pasted text like "Code: 123 456" and send it as soon as 6 digits are in.
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(digits);
              if (digits.length === 6) submit(digits);
            }}
            placeholder="••••••"
            className="!h-16 text-center font-mono !text-3xl tracking-[0.5em]"
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={code.length !== 6 || verify.isPending}>
          {verify.isPending ? 'Checking…' : 'Confirm and create account'}
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
        <button
          type="button"
          disabled={wait > 0 || resend.isPending}
          onClick={() =>
            resend.mutate(email, {
              onSuccess: (r) => {
                setNextResend(r.resendAfter);
                setResent(true);
                setCode('');
                verify.reset();
              },
            })
          }
          className="font-semibold text-brand hover:underline disabled:text-muted disabled:no-underline"
        >
          {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
        </button>
        <button type="button" onClick={onBack} className="font-semibold text-muted hover:text-text">
          Use a different email
        </button>
      </div>
    </AuthShell>
  );
}

export function ForgotPage() {
  const { forgot } = useAccountRecovery();
  const [email, setEmail] = useState('');
  if (forgot.isSuccess) {
    return (
      <AuthShell title="Check your email">
        <p className="text-muted">
          {forgot.data.email
            ? `If ${email} has a ClassDeck account, we’ve sent it a link to choose a new password. The link works for one hour. Check your spam folder too.`
            : 'Email isn’t set up on this server, so we can’t send you a link. Please ask your administrator to reset your password.'}
        </p>
        <Link to="/login" className="mt-6 inline-block font-semibold text-brand hover:underline">
          Back to sign in
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we’ll send you a link to choose a new one.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          forgot.mutate(email.trim());
        }}
        className="space-y-4"
      >
        {forgot.error && <Alert>{forgot.error.message}</Alert>}
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={forgot.isPending}>
          Send reset link
        </Button>
      </form>
      <Link to="/login" className="mt-6 inline-block text-sm font-semibold text-brand hover:underline">
        Back to sign in
      </Link>
    </AuthShell>
  );
}

export function ResetPage() {
  const { token = '' } = useParams();
  const info = useResetInfo(token);
  const { reset } = useAccountRecovery();
  const navigate = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  if (info.error) {
    return (
      <AuthShell title="This link can’t be used">
        <Alert>{info.error.message}</Alert>
        <Link to="/forgot" className="mt-6 inline-block font-semibold text-brand hover:underline">
          Ask for a new link
        </Link>
      </AuthShell>
    );
  }
  const mismatch = pw2.length > 0 && pw !== pw2;
  return (
    <AuthShell title="Choose a password" subtitle={info.data ? `For ${info.data.email}` : ' '}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pw === pw2) reset.mutate({ token, password: pw }, { onSuccess: () => navigate('/', { replace: true }) });
        }}
        className="space-y-4"
      >
        {reset.error && <Alert>{reset.error.message}</Alert>}
        <Field label="New password" hint="At least 8 characters.">
          <Input type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </Field>
        <Field label="Repeat the password" error={mismatch ? 'The passwords don’t match.' : undefined}>
          <Input type="password" autoComplete="new-password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={reset.isPending || mismatch || !info.data}>
          Save password and sign in
        </Button>
      </form>
    </AuthShell>
  );
}
