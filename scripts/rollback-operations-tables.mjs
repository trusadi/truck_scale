// Stop the app before running. Rebuilds the single "operations" record from the tables so an older
// build can run again, then empties the tables so the next upgrade copies from that record afresh.
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const path = resolve(process.env.DATABASE_PATH || "data/app.db");
const db = new Database(path, { fileMustExist: true });
try {
  const meta = (key) => db.prepare("SELECT value FROM ops_meta WHERE key = ?").get(key)?.value;
  if (!meta("migrated_at")) {
    console.log("Nothing to roll back: this database still uses the single operations record.");
    process.exit(0);
  }
  const folder = join(dirname(path), "backups");
  mkdirSync(folder, { recursive: true });
  const backup = join(folder, "pre-rollback-" + new Date().toISOString().replace(/[:.]/g, "-") + ".db");
  await db.backup(backup);
  console.log("Backup written to " + backup);

  const previous = db.prepare("SELECT data FROM blobs WHERE key = 'operations'").get();
  const revision = Math.max(Number(meta("change_seq") ?? 0), previous ? JSON.parse(previous.data).revision : 0) + 1;
  const visits = db.prepare("SELECT data FROM visits ORDER BY rowid").all().map((row) => JSON.parse(row.data));
  const operations = {
    ...JSON.parse(meta("config")),
    revision,
    visits,
    notifications: db.prepare("SELECT data FROM notifications ORDER BY rowid").all().map((row) => JSON.parse(row.data)),
    audit: db.prepare("SELECT at, by, text FROM audit_log ORDER BY seq").all(),
  };
  db.transaction(() => {
    db.prepare(
      "INSERT INTO blobs (key, data, etag) VALUES ('operations', ?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data, etag = excluded.etag",
    ).run(JSON.stringify(operations), randomUUID());
    for (const table of ["visits", "visit_documents", "notifications", "audit_log", "ops_meta"])
      db.prepare("DELETE FROM " + table).run();
  }).immediate();
  console.log(`Rolled back ${visits.length} deliveries into the single operations record (revision ${revision}).`);
} finally {
  db.close();
}
