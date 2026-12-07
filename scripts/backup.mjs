import Database from "better-sqlite3";
import { copyFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const sourcePath = resolve(process.env.DATABASE_PATH || "data/app.db");
const backupDir = resolve(process.env.BACKUP_DIR || "backups");
const copyDir = process.env.BACKUP_COPY_DIR ? resolve(process.env.BACKUP_COPY_DIR) : "";
const keep = Number(process.env.BACKUP_KEEP || 30);

function prune(dir) {
  const backups = readdirSync(dir)
    .filter((name) => /^app-.*\.db$/.test(name))
    .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const old of backups.slice(keep)) {
    unlinkSync(join(dir, old.name));
    console.log(`Removed old backup ${old.name} from ${dir} (keeping the newest ${keep})`);
  }
}

mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const destPath = join(backupDir, `app-${stamp}.db`);

const db = new Database(sourcePath, { readonly: true });
try {
  await db.backup(destPath);
} finally {
  db.close();
}
console.log(`Backup written to ${destPath}`);

prune(backupDir);

// The local backup is already safe by now, so a copy failure only changes the exit code.
if (copyDir) {
  try {
    mkdirSync(copyDir, { recursive: true });
    copyFileSync(destPath, join(copyDir, basename(destPath)));
    console.log(`Copy written to ${join(copyDir, basename(destPath))}`);
    prune(copyDir);
  } catch (error) {
    console.error(`Could not copy the backup to ${copyDir}: ${error.message}`);
    process.exitCode = 1;
  }
}
