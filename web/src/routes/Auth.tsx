import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Link, Navigate, useNavigate } from 'react-router';
import { useAccountRecovery, useAuthAction, useAuthStatus, useInviteInfo, useMe, useResetInfo } from '../api/hooks';
import { Logo, ThemeToggle } from '../components/Layout';
import { Alert, Button, Field, Input } from '../components/ui';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex items-center justify-between px-4 py-4 sm:px-6">
        <Logo />
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-start justify-center px-4 pt-[6vh] pb-12">
        <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1.5 text-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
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

  if (me) return <Navigate to="/" replace />;
  const setup = status.data?.needsSetup;

  if (status.data && !status.data.registrationOpen) {
    return (
      <AuthShell title="Sign-up is by invitation">
        <p className="text-muted">Ask your administrator for an invitation link. It lets you create your account in a minute.</p>
        <Link to="/login" className="mt-6 inline-block font-semibold text-brand hover:underline">
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate(form, { onSuccess: () => navigate('/') });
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
        <Field label="Email">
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

export function JoinPage() {
  const { token = '' } = useParams();
  const invite = useInviteInfo(token);
  const register = useAuthAction('register');
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const lockedEmail = invite.data?.email ?? null;

  if (invite.error) {
    return (
      <AuthShell title="This invitation can’t be used">
        <Alert>{invite.error.message}</Alert>
        <Link to="/login" className="mt-6 inline-block font-semibold text-brand hover:underline">
          Go to sign in
        </Link>
      </AuthShell>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate({ ...form, email: lockedEmail ?? form.email, inviteToken: token }, { onSuccess: () => navigate('/', { replace: true }) });
  };
  return (
    <AuthShell title="Join ClassDeck" subtitle="You’ve been invited. Create your account to start.">
      <form onSubmit={submit} className="space-y-4">
        {register.error && <Alert>{register.error.message}</Alert>}
        <Field label="Your name">
          <Input autoComplete="name" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Email" hint={lockedEmail ? 'This invitation is for this address.' : undefined}>
          <Input
            type="email"
            autoComplete="email"
            required
            readOnly={Boolean(lockedEmail)}
            value={lockedEmail ?? form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className={lockedEmail ? 'bg-surface-2' : ''}
          />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <Input type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Button type="submit" size="lg" className="w-full" disabled={register.isPending || invite.isLoading}>
          {register.isPending ? 'Creating…' : 'Create account'}
        </Button>
      </form>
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
