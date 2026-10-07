// Writes a consistent copy of the live SQLite database (safe while the app is running).
// Usage: node dist/cli/snapshot.js <output-file>
import path from 'node:path';
import Database from 'better-sqlite3';

const out = process.argv[2];
if (!out) {
  console.error('Usage: node dist/cli/snapshot.js <output-file>');
  process.exit(2);
}
const dataDir = path.resolve(process.env.DATA_DIR ?? './data');
const db = new Database(path.join(dataDir, 'classdeck.db'), { readonly: true, fileMustExist: true });
await db.backup(out);
db.close();
console.log(`Database snapshot written to ${out}`);
