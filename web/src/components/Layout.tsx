import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { LibraryBig, ListVideo, LogOut, Moon, Plus, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { useAuthAction, useMe } from '../api/hooks';
import { ButtonLink } from './ui';
import { NotificationBell } from './NotificationBell';
import { Avatar } from './Avatar';
import { Menu } from './Menu';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 font-bold text-lg tracking-tight">
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className="max-sm:sr-only">ClassDeck</span>
    </Link>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  return (
    <button
      type="button"
      onClick={() => {
        setDark(!dark);
        try {
          localStorage.setItem('cd.theme', dark ? 'light' : 'dark');
        } catch {
          /* ignore */
        }
      }}
      className="grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-text"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
    >
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

const navCls = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-xl px-3 h-10 text-[0.9375rem] font-semibold ${isActive ? 'bg-brand-soft text-brand-text' : 'text-muted hover:text-text hover:bg-surface-2'}`;

export function AppLayout() {
  const { data: me } = useMe();
  const logout = useAuthAction('logout');
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur">
        {/* Full width: brand and navigation hug the left edge, actions the right edge. */}
        <div className="flex h-16 w-full items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Logo />
          <nav className="ml-1 flex items-center gap-1 sm:ml-2" aria-label="Main">
            <NavLink to="/" end className={navCls} aria-label="My Library">
              <LibraryBig className="size-5" /> <span className="max-md:hidden">My Library</span>
            </NavLink>
            <NavLink to="/plans" className={navCls} aria-label="Lesson plans">
              <ListVideo className="size-5" /> <span className="max-md:hidden">Lesson plans</span>
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ButtonLink to="/new" className="max-sm:px-3" aria-label="New lesson">
              <Plus className="size-5" /> <span className="max-sm:hidden">New lesson</span>
            </ButtonLink>
            <NotificationBell />
            <ThemeToggle />
            {me && (
              <Menu
                label={`Account menu for ${me.name}`}
                triggerClassName="grid size-10 place-items-center rounded-full hover:ring-3 hover:ring-brand/25"
                trigger={<Avatar id={me.id} name={me.name} url={me.avatarUrl} size={32} />}
                items={[
                  { label: 'Your profile', icon: <UserRound className="size-4" />, onSelect: () => navigate('/profile') },
                  ...(me.role === 'admin' ? [{ label: 'Administration', icon: <ShieldCheck className="size-4" />, onSelect: () => navigate('/admin') }] : []),
                  { label: 'Sign out', icon: <LogOut className="size-4" />, onSelect: () => logout.mutate(undefined, { onSuccess: () => navigate('/login') }) },
                ]}
              />
            )}
          </div>
        </div>
      </header>
      {/* Pages that read best as a narrow column (profile, trash, plan editor) centre themselves. */}
      <main className="w-full px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
