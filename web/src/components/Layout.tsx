import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { LibraryBig, LogOut, Moon, Plus, Sun } from 'lucide-react';
import { useAuthAction, useMe } from '../api/hooks';
import { ButtonLink } from './ui';

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 font-bold text-lg tracking-tight">
      <img src="/favicon.svg" alt="" className="size-8" />
      ClassDeck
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
  `flex items-center gap-2 rounded-xl px-3 h-10 text-[15px] font-semibold ${isActive ? 'bg-brand-soft text-brand-text' : 'text-muted hover:text-text hover:bg-surface-2'}`;

export function AppLayout() {
  const { data: me } = useMe();
  const logout = useAuthAction('logout');
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4">
          <Logo />
          <nav className="ml-2 hidden items-center gap-1 sm:flex" aria-label="Main">
            <NavLink to="/" end className={navCls}>
              <LibraryBig className="size-5" /> My Library
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ButtonLink to="/new" className="max-sm:px-3" aria-label="New lesson">
              <Plus className="size-5" /> <span className="max-sm:hidden">New lesson</span>
            </ButtonLink>
            <ThemeToggle />
            <span className="hidden max-w-40 truncate px-2 text-sm text-muted md:block" title={me?.email}>
              {me?.name}
            </span>
            <button
              type="button"
              onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/login') })}
              className="grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-text"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
