import type { DB } from '../db/index.js';

export function audit(
  db: DB,
  e: { actorId?: string | null; action: string; target?: string | null; ip?: string | null; details?: unknown },
) {
  db.prepare('INSERT INTO audit_log (at, actor_id, action, target, ip, details) VALUES (?, ?, ?, ?, ?, ?)').run(
    Date.now(),
    e.actorId ?? null,
    e.action,
    e.target ?? null,
    e.ip ?? null,
    e.details === undefined ? null : JSON.stringify(e.details),
  );
}
