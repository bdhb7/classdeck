import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { useMarkNotificationsRead, useNotifications } from '../api/hooks';
import { timeAgo } from '../lib/format';

export function NotificationBell() {
  const { data } = useNotifications(true);
  const markRead = useMarkNotificationsRead();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const unread = data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          if (!open && unread) markRead.mutate();
        }}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
        title="Notifications"
        className="relative grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-text"
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 grid min-w-4.5 place-items-center rounded-full bg-danger px-1 text-[0.6875rem] leading-4.5 font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-2 shadow-xl">
          <p className="px-3 pt-2 pb-1 text-sm font-bold">Notifications</p>
          {!data?.items.length && <p className="px-3 py-6 text-center text-sm text-muted">Nothing new.</p>}
          <ul className="max-h-96 overflow-y-auto">
            {data?.items.map((n) => (
              <li key={n.id}>
                <Link
                  to={n.data.lessonId ? `/lessons/${n.data.lessonId}` : '/?scope=shared'}
                  onClick={() => setOpen(false)}
                  className={`block rounded-xl px-3 py-2.5 hover:bg-surface-2 ${n.read ? '' : 'bg-brand-soft/60'}`}
                >
                  <span className="block text-[0.9375rem]">
                    <b>{n.data.by}</b> shared <b>“{n.data.title}”</b> with you
                  </span>
                  <span className="text-xs text-muted">
                    {timeAgo(n.createdAt)} · {n.data.permission === 'edit' ? 'you can edit' : 'you can view'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
