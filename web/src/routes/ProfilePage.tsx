import { useEffect, useRef, useState } from 'react';
import { useMe, useProfileActions } from '../api/hooks';
import { Avatar } from '../components/Avatar';
import { Alert, Button, Field, Input, Spinner } from '../components/ui';

export function ProfilePage() {
  const { data: me } = useMe();
  const actions = useProfileActions();
  const [name, setName] = useState('');
  const [pw, setPw] = useState({ current: '', password: '', repeat: '' });
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setName(me?.name ?? ''), [me?.name]);
  if (!me) return <Spinner />;
  const mismatch = pw.repeat.length > 0 && pw.password !== pw.repeat;

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <h1 className="text-2xl font-bold sm:text-3xl">Your profile</h1>

      <section className="space-y-5 rounded-3xl border border-border bg-surface p-6">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar id={me.id} name={me.name} url={me.avatarUrl} size={80} />
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => file.current?.click()} disabled={actions.avatar.isPending}>
                {actions.avatar.isPending ? 'Uploading…' : 'Upload a photo'}
              </Button>
              {me.avatarUrl && (
                <Button variant="ghost" size="sm" onClick={() => actions.removeAvatar.mutate()}>
                  Remove
                </Button>
              )}
            </div>
            <p className="text-sm text-muted">PNG, JPEG or WebP, up to 1 MB.</p>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) actions.avatar.mutate(f);
              }}
            />
          </div>
        </div>
        {actions.avatar.error && <Alert>{actions.avatar.error.message}</Alert>}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) actions.rename.mutate(name.trim());
          }}
        >
          <Field label="Display name" hint="Shown to colleagues when you share lessons.">
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Email">
            <Input value={me.email} readOnly className="bg-surface-2" />
          </Field>
          {actions.rename.error && <Alert>{actions.rename.error.message}</Alert>}
          {actions.rename.isSuccess && name === me.name && <Alert kind="info">Saved.</Alert>}
          <Button type="submit" disabled={!name.trim() || name.trim() === me.name || actions.rename.isPending}>
            Save name
          </Button>
        </form>
      </section>

      <section className="space-y-4 rounded-3xl border border-border bg-surface p-6">
        <h2 className="text-lg font-bold">Change password</h2>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (pw.password === pw.repeat)
              actions.password.mutate({ current: pw.current, password: pw.password }, { onSuccess: () => setPw({ current: '', password: '', repeat: '' }) });
          }}
        >
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          </Field>
          <Field label="New password" hint="At least 8 characters.">
            <Input type="password" autoComplete="new-password" required minLength={8} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} />
          </Field>
          <Field label="Repeat the new password" error={mismatch ? 'The passwords don’t match.' : undefined}>
            <Input type="password" autoComplete="new-password" required minLength={8} value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} />
          </Field>
          {actions.password.error && <Alert>{actions.password.error.message}</Alert>}
          {actions.password.isSuccess && <Alert kind="info">Password changed. You were signed out on your other devices.</Alert>}
          <Button type="submit" disabled={mismatch || actions.password.isPending}>
            Change password
          </Button>
        </form>
      </section>
    </div>
  );
}
