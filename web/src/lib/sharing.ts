import type { Lesson } from '../api/client';

/** "Shared: 2 people · public link · school library", or null when only I can open the lesson. */
export function sharingSummary(s: Lesson['sharing']): string | null {
  if (!s) return null;
  const parts = [
    s.people > 0 && `${s.people} ${s.people === 1 ? 'person' : 'people'}`,
    s.link && 'public link',
    s.school && 'school library',
  ].filter(Boolean);
  return parts.length ? `Shared: ${parts.join(' · ')}` : null;
}
