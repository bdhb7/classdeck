import { coverGradient } from '../lib/format';

export function Avatar({ name, url, id, size = 36 }: { name: string; url?: string | null; id: string; size?: number }) {
  // Letters only, so "Ms Hoa (Admin)" gives "HA", not "H(".
  const initials = name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return url ? (
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-bold text-white"
      style={{ width: size, height: size, background: coverGradient(id), fontSize: size * 0.38 }}
    >
      {initials || '?'}
    </span>
  );
}
