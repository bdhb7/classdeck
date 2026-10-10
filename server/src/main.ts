import { loadConfig } from './config.js';
import { buildApp, buildContentServer, createContext } from './app.js';
import { collectGarbage } from './storage/gc.js';
import { purgeExpiredTrash } from './lessons/library.js';
import { purgeOldPendingSignups } from './auth/signup.js';

const cfg = loadConfig();
const ctx = createContext(cfg);
const app = await buildApp(ctx);
const content = buildContentServer(ctx);

await content.listen({ host: cfg.host, port: cfg.contentPort });
await app.listen({ host: cfg.host, port: cfg.appPort });
app.log.info(`ClassDeck app → ${cfg.appOrigin} (port ${cfg.appPort}); content → ${cfg.contentOrigin} (port ${cfg.contentPort}); data in ${cfg.dataDir}`);

// Hourly housekeeping: expired sessions, stale drafts, unreferenced files.
const housekeeping = () => {
  try {
    ctx.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    ctx.db.prepare('DELETE FROM lesson_drafts WHERE updated_at < ?').run(Date.now() - 30 * 24 * 3600_000);
    ctx.db.prepare('DELETE FROM notifications WHERE created_at < ?').run(Date.now() - 90 * 24 * 3600_000);
    ctx.db.prepare('DELETE FROM share_links WHERE expires_at IS NOT NULL AND expires_at < ?').run(Date.now());
    ctx.db.prepare('DELETE FROM auth_tokens WHERE expires_at < ?').run(Date.now() - 30 * 24 * 3600_000);
    purgeOldPendingSignups(ctx);
    const purged = purgeExpiredTrash(ctx);
    if (purged) app.log.info(`Emptied ${purged} lessons from the trash (older than 30 days)`);
    const gc = collectGarbage(ctx);
    if (gc.deleted) app.log.info(`Removed ${gc.deleted} unused files (${Math.round(gc.freed / 1024)} KB)`);
  } catch (err) {
    app.log.error(err, 'housekeeping failed');
  }
};
setTimeout(housekeeping, 60_000).unref();
setInterval(housekeeping, 3600_000).unref();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, async () => {
    await Promise.allSettled([app.close(), content.close()]);
    ctx.db.close();
    process.exit(0);
  });
}
