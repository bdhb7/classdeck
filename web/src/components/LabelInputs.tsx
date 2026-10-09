import { useId, useState } from 'react';
import { X } from 'lucide-react';

/** A row of toggle chips for choosing several values (levels, skills). */
export function ChipToggles({ label, options, value, onChange }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== o) : [...value, o])}
              className={`h-9 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
                on ? 'border-brand bg-brand text-white dark:text-[#2a1a24]' : 'border-border bg-surface text-text hover:bg-surface-2'
              }`}
            >
              {o}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Free-text tags: Enter or comma adds, × removes, suggestions from tags already in use. */
export function TagInput({ value, onChange, suggestions }: { value: string[]; onChange: (v: string[]) => void; suggestions: string[] }) {
  const [text, setText] = useState('');
  const listId = useId();
  const add = (raw: string) => {
    const t = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase()) && value.length < 20) onChange([...value, t]);
    setText('');
  };
  return (
    <div>
      <label htmlFor={`${listId}-input`} className="mb-2 block text-sm font-semibold">
        Tags
      </label>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2 focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/20">
        {value.map((t) => (
          <span key={t} className="inline-flex h-8 items-center gap-1 rounded-full bg-brand-soft pr-1 pl-3 text-sm font-semibold text-brand-text">
            {t}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== t))} className="grid size-6 place-items-center rounded-full hover:bg-brand/20" aria-label={`Remove tag ${t}`}>
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          id={`${listId}-input`}
          list={listId}
          value={text}
          onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => text && add(text)}
          placeholder={value.length ? '' : 'e.g. animals, unit 3, halloween'}
          className="h-8 min-w-32 flex-1 bg-transparent px-1 text-[0.9375rem] outline-none placeholder:text-muted/70"
        />
        <datalist id={listId}>
          {suggestions
            .filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      </div>
      <p className="mt-1.5 text-sm text-muted">Press Enter or comma after each tag.</p>
    </div>
  );
}
