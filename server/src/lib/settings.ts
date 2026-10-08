import type { Ctx } from '../app.js';
import { getSetting, setSetting } from '../db/index.js';
import { LEVELS, SKILLS } from '../lessons/taxonomy.js';

// Admin-editable settings live in the `settings` table; environment variables only provide the defaults.

export type RegistrationMode = 'open' | 'invite';

export function registrationMode(ctx: Ctx): RegistrationMode {
  const v = getSetting(ctx.db, 'registration_mode') ?? ctx.cfg.registrationMode;
  return v === 'open' ? 'open' : 'invite'; // legacy 'closed' behaves like invite-only
}

export function schoolLibraryEnabled(ctx: Ctx): boolean {
  const v = getSetting(ctx.db, 'school_library');
  return v === undefined ? ctx.cfg.schoolLibrary : v === 'true';
}

export interface Taxonomy {
  levels: string[];
  skills: string[];
}

export function taxonomy(ctx: Ctx): Taxonomy {
  const raw = getSetting(ctx.db, 'taxonomy');
  if (raw) {
    try {
      const t = JSON.parse(raw) as Taxonomy;
      if (Array.isArray(t.levels) && Array.isArray(t.skills)) return t;
    } catch {
      /* fall back to defaults */
    }
  }
  return { levels: [...LEVELS], skills: [...SKILLS] };
}

export const saveSetting = (ctx: Ctx, key: string, value: string) => setSetting(ctx.db, key, value);
