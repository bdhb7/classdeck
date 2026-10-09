import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
}

/** Small dropdown menu: click or Enter opens, arrows move, Esc closes and returns focus. */
export function Menu({
  trigger,
  label,
  items,
  align = 'right',
  subtle,
  triggerClassName,
}: {
  trigger: ReactNode;
  label: string;
  items: MenuItem[];
  align?: 'left' | 'right';
  /** Borderless trigger that only shows on hover/focus of the parent `.group` (for dense lists). */
  subtle?: boolean;
  /** Replaces the trigger button's styling entirely. */
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  // Opened with the keyboard → put focus on the first item (so arrows work and it's highlighted).
  // Opened with the mouse → focus the menu itself, so no item looks "hovered" before the pointer gets there.
  const openedByKeyboard = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    if (openedByKeyboard.current) root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    else root.current?.querySelector<HTMLElement>('[role=menu]')?.focus();
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const els = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      els[i < 0 ? els.length - 1 : (i - 1 + els.length) % els.length]?.focus();
    }
  };

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onPointerDown={() => (openedByKeyboard.current = false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') openedByKeyboard.current = true;
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            openedByKeyboard.current = true;
            setOpen(true);
          }
        }}
        onClick={() => setOpen(!open)}
        className={
          triggerClassName
            ? triggerClassName
            : subtle
            ? `grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text focus-visible:opacity-100 group-hover:opacity-100 ${open ? 'opacity-100' : 'opacity-100 lg:opacity-0'}`
            : 'grid size-10 place-items-center rounded-xl border border-border text-muted hover:bg-surface-2 hover:text-text'
        }
      >
        {trigger}
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          tabIndex={-1}
          className={`absolute z-30 outline-none mt-1.5 min-w-56 rounded-xl border border-border bg-surface p-1.5 shadow-xl ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[0.9375rem] font-medium whitespace-nowrap focus:outline-none ${
                it.danger ? 'text-danger hover:bg-danger-soft focus-visible:bg-danger-soft' : 'hover:bg-surface-2 focus-visible:bg-surface-2'
              }`}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
