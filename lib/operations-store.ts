import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type Database from "better-sqlite3";
import { database, databasePath } from "./blob-storage";
import { HttpError } from "./http-error";
import {
  applyCommand,
  createOperations,
  matchScope,
  normalizeOperations,
  operationalDatePHT,
  type Actor,
  type Command,
  type Event,
  type Notification,
  type Operations,
  type Visit,
} from "./operations";

type Db = Database.Database;
export type Config = Omit<Operations, "revision" | "visits" | "notifications" | "audit">;
export type StoredVisit = Visit & { version: number };
export type Versions = { version?: number; configRevision?: number };

export const HISTORY_DAYS = 7;
export const SEED_OWNER = "system@smf.local";
const ACTIVE_STAGES = ["waiting", "called", "held", "first_weigh", "handling", "second_weigh", "approval"];
const CONFIG_COMMANDS = new Set([
  "settings",
  "add_recipient",
  "remove_recipient",
  "add_material",
  "add_company",
  "remove_company",
  "add_site",
  "remove_site",
  "toggle_site_packaging",
  "update_material",
]);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ops_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  company TEXT NOT NULL,
  plant TEXT NOT NULL,
  direction TEXT NOT NULL,
  stage TEXT NOT NULL,
  op_day TEXT,
  token TEXT NOT NULL,
  version INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visits_plant_stage ON visits (plant, stage);
CREATE INDEX IF NOT EXISTS visits_plant_op_day ON visits (plant, op_day);
CREATE INDEX IF NOT EXISTS visits_plant_date ON visits (plant, date);
CREATE INDEX IF NOT EXISTS visits_date ON visits (date);
CREATE INDEX IF NOT EXISTS visits_stage ON visits (stage);
CREATE INDEX IF NOT EXISTS visits_company ON visits (company);
CREATE INDEX IF NOT EXISTS visits_token ON visits (token);
CREATE TABLE IF NOT EXISTS visit_documents (
  visit_id TEXT NOT NULL,
  plant TEXT NOT NULL,
  document TEXT NOT NULL,
  item TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visit_documents_lookup ON visit_documents (plant, document, item);
CREATE INDEX IF NOT EXISTS visit_documents_visit ON visit_documents (visit_id);
CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, visit_id TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS notifications_visit ON notifications (visit_id);
CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  by TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scale_devices (
  device_id TEXT PRIMARY KEY COLLATE NOCASE,
  plant TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
`;

const statements = new WeakMap<Db, Map<string, Database.Statement>>();
function sql(db: Db, text: string) {
  let cache = statements.get(db);
  if (!cache) statements.set(db, (cache = new Map()));
  let statement = cache.get(text);
  if (!statement) cache.set(text, (statement = db.prepare(text)));
  return statement;
}
const meta = (db: Db, key: string) =>
  (sql(db, "SELECT value FROM ops_meta WHERE key = ?").get(key) as { value: string } | undefined)?.value;
const setMeta = (db: Db, key: string, value: string) =>
  sql(db, "INSERT INTO ops_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);

export function todayPHT(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
function shiftDate(date: string, days: number) {
  const value = new Date(date + "T00:00:00.000Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
const configOf = ({ revision: _r, visits: _v, notifications: _n, audit: _a, ...config }: Operations): Config => config;
const conflict = (message: string) => new HttpError(message, 409);

let prepared: Promise<Db> | null = null;
export function opsDb(): Promise<Db> {
  prepared ??= prepare().catch((error) => {
    prepared = null;
    throw error;
  });
  return prepared;
}
async function prepare() {
  const db = database();
  db.exec(SCHEMA);
  if (meta(db, "migrated_at")) return db;
  const legacy = sql(db, "SELECT data FROM blobs WHERE key = 'operations'").get() as { data: string } | undefined;
  if (legacy) {
    const folder = join(dirname(databasePath()), "backups");
    mkdirSync(folder, { recursive: true });
    await db.backup(join(folder, "pre-tables-" + new Date().toISOString().replace(/[:.]/g, "-") + ".db"));
  }
  writeTransaction(db, () => {
    if (meta(db, "migrated_at")) return;
    const source = legacy
      ? normalizeOperations(JSON.parse(legacy.data) as Operations)
      : createOperations(todayPHT(), SEED_OWNER);
    for (const visit of source.visits) writeVisit(db, visit, 1);
    for (const notification of source.notifications) insertNotification(db, notification);
    appendAudit(db, source.audit);
    setMeta(db, "config", JSON.stringify(configOf(source)));
    setMeta(db, "config_revision", "1");
    setMeta(db, "change_seq", String(source.revision));
    if (legacy) setMeta(db, "migrated_from_revision", String(source.revision));
    setMeta(db, "migrated_at", new Date().toISOString());
  });
  return db;
}

// IMMEDIATE takes the write lock up front, so checks and writes in one call cannot interleave with another connection.
export function writeTransaction<T>(db: Db, work: () => T): T {
  return db.transaction(work).immediate();
}

export function loadConfig(db: Db) {
  return {
    config: JSON.parse(meta(db, "config")!) as Config,
    configRevision: Number(meta(db, "config_revision")),
  };
}
export function saveConfig(db: Db, config: Config, revision: number) {
  setMeta(db, "config", JSON.stringify(config));
  setMeta(db, "config_revision", String(revision));
}
export const changeSeq = (db: Db) => Number(meta(db, "change_seq") ?? 0);
export function recordChange(db: Db) {
  const next = changeSeq(db) + 1;
  setMeta(db, "change_seq", String(next));
  return next;
}

// Which plant each weighbridge device belongs to, for senders that cannot supply a plant code.
export type ScaleDevice = { deviceId: string; plant: string; updatedAt: string; updatedBy: string };
export const listScaleDevices = (db: Db) =>
  sql(
    db,
    "SELECT device_id AS deviceId, plant, updated_at AS updatedAt, updated_by AS updatedBy FROM scale_devices ORDER BY plant, device_id",
  ).all() as ScaleDevice[];
export const scaleDevicePlant = (db: Db, deviceId: string) =>
  (sql(db, "SELECT plant FROM scale_devices WHERE device_id = ?").get(deviceId.trim()) as { plant: string } | undefined)?.plant;
export function saveScaleDevice(db: Db, deviceId: string, plant: string, by: string) {
  writeTransaction(db, () => {
    if (!loadConfig(db).config.sites.some((site) => site.id === plant))
      throw new HttpError("Select an existing site.");
    sql(
      db,
      `INSERT INTO scale_devices (device_id, plant, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET plant = excluded.plant, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).run(deviceId.trim(), plant, new Date().toISOString(), by);
  });
}
export function removeScaleDevice(db: Db, deviceId: string) {
  sql(db, "DELETE FROM scale_devices WHERE device_id = ?").run(deviceId.trim());
}

type VisitRow = { data: string; version: number };
const fromRow = (row: VisitRow): StoredVisit => ({ ...(JSON.parse(row.data) as Visit), version: row.version });
export function writeVisit(db: Db, visit: Visit, version: number) {
  const { version: _version, ...data } = visit;
  sql(
    db,
    `INSERT INTO visits (id, date, company, plant, direction, stage, op_day, token, version, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET date = excluded.date, company = excluded.company, plant = excluded.plant,
       direction = excluded.direction, stage = excluded.stage, op_day = excluded.op_day, token = excluded.token,
       version = excluded.version, data = excluded.data`,
  ).run(
    data.id,
    data.date,
    data.company,
    data.plant,
    data.direction,
    data.stage,
    data.arrivedAt ? operationalDatePHT(data.arrivedAt) : null,
    data.token,
    version,
    JSON.stringify(data),
  );
  sql(db, "DELETE FROM visit_documents WHERE visit_id = ?").run(data.id);
  const insert = sql(db, "INSERT INTO visit_documents (visit_id, plant, document, item) VALUES (?, ?, ?, ?)");
  for (const line of data.lines) if (line.document) insert.run(data.id, data.plant, line.document, line.item);
}
export function deleteVisit(db: Db, id: string) {
  sql(db, "DELETE FROM visits WHERE id = ?").run(id);
  sql(db, "DELETE FROM visit_documents WHERE visit_id = ?").run(id);
}
export function getVisit(db: Db, id: string) {
  const row = sql(db, "SELECT data, version FROM visits WHERE id = ?").get(id) as VisitRow | undefined;
  return row ? fromRow(row) : undefined;
}
export function visitsOnDate(db: Db, plant: string, date: string) {
  return (sql(db, "SELECT data, version FROM visits WHERE plant = ? AND date = ? ORDER BY rowid").all(plant, date) as VisitRow[]).map(fromRow);
}
export function visitsWithDocument(db: Db, plant: string, document: string, item: string) {
  return (
    sql(
      db,
      `SELECT data, version FROM visits WHERE id IN
         (SELECT visit_id FROM visit_documents WHERE plant = ? AND document = ? AND item = ?) ORDER BY rowid`,
    ).all(plant, document, item) as VisitRow[]
  ).map(fromRow);
}
// The queue rules in applyCommand only look at the same site's active trucks and today's arrivals.
function workingSet(db: Db, target: StoredVisit, now: string) {
  const rows = sql(
    db,
    `SELECT data, version FROM visits WHERE plant = ? AND id <> ?
       AND (stage IN (${ACTIVE_STAGES.map(() => "?").join(", ")}) OR op_day = ?) ORDER BY rowid`,
  ).all(target.plant, target.id, ...ACTIVE_STAGES, operationalDatePHT(now)) as VisitRow[];
  return [target, ...rows.map(fromRow)];
}
function visitsReferencing(db: Db, column: "plant" | "company", value: string) {
  const query = column === "plant" ? "SELECT data, version FROM visits WHERE plant = ? LIMIT 1" : "SELECT data, version FROM visits WHERE company = ? LIMIT 1";
  return (sql(db, query).all(value) as VisitRow[]).map(fromRow);
}
function windowVisits(db: Db, today: string, plant?: string) {
  const since = shiftDate(today, -HISTORY_DAYS);
  const rows = plant
    ? sql(db, "SELECT data, version FROM visits WHERE plant = ? AND (stage <> 'completed' OR date >= ?) ORDER BY rowid").all(plant, since)
    : sql(db, "SELECT data, version FROM visits WHERE stage <> 'completed' OR date >= ? ORDER BY rowid").all(since);
  return (rows as VisitRow[]).map(fromRow);
}

export function insertNotification(db: Db, notification: Notification) {
  sql(db, "INSERT INTO notifications (id, visit_id, data) VALUES (?, ?, ?)").run(
    notification.id,
    notification.visitId,
    JSON.stringify(notification),
  );
}
export function getNotification(db: Db, id: string) {
  const row = sql(db, "SELECT data FROM notifications WHERE id = ?").get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as Notification) : undefined;
}
export function updateNotification(db: Db, notification: Notification) {
  sql(db, "UPDATE notifications SET data = ? WHERE id = ?").run(JSON.stringify(notification), notification.id);
}
function notificationsFor(db: Db, visitIds: string[]) {
  return (
    sql(db, "SELECT data FROM notifications WHERE visit_id IN (SELECT value FROM json_each(?)) ORDER BY rowid").all(
      JSON.stringify(visitIds),
    ) as { data: string }[]
  ).map((row) => JSON.parse(row.data) as Notification);
}
export function appendAudit(db: Db, events: Event[]) {
  const insert = sql(db, "INSERT INTO audit_log (at, by, text) VALUES (?, ?, ?)");
  for (const event of events) insert.run(event.at, event.by, event.text);
}
function recentAudit(db: Db, limit: number) {
  return sql(db, "SELECT at, by, text FROM (SELECT * FROM audit_log ORDER BY seq DESC LIMIT ?) ORDER BY seq").all(limit) as Event[];
}

export type OperationsView = Omit<Operations, "visits"> & { visits: StoredVisit[]; configRevision: number };

export function viewFor(db: Db, actor: Actor, today = todayPHT()): OperationsView {
  const { config, configRevision } = loadConfig(db);
  const visits = windowVisits(db, today, actor.plant === "ALL" ? undefined : actor.plant).filter(
    (visit) => actor.isAdmin || matchScope(actor, visit),
  );
  return {
    ...config,
    revision: changeSeq(db),
    configRevision,
    visits,
    notifications: notificationsFor(db, visits.map((visit) => visit.id)),
    audit: recentAudit(db, 50),
  };
}
export function boardState(db: Db, today = todayPHT()) {
  return { ...loadConfig(db).config, revision: changeSeq(db), visits: windowVisits(db, today) };
}
export function trackingState(db: Db, token: string): Operations | null {
  const row = sql(db, "SELECT data, version FROM visits WHERE token = ?").get(token) as VisitRow | undefined;
  if (!row) return null;
  const visit = fromRow(row);
  const queue = (
    sql(
      db,
      "SELECT data, version FROM visits WHERE plant = ? AND direction = ? AND date = ? AND stage = 'waiting' AND id <> ?",
    ).all(visit.plant, visit.direction, visit.date, visit.id) as VisitRow[]
  ).map(fromRow);
  return { ...loadConfig(db).config, revision: changeSeq(db), visits: [visit, ...queue], notifications: [], audit: [] };
}

export function applyAndSave(
  db: Db,
  command: Command,
  actor: Actor,
  now: string,
  emailConfigured: boolean,
  versions: Versions,
) {
  writeTransaction(db, () => {
    const { config, configRevision } = loadConfig(db);
    let visits: StoredVisit[] = [];
    if (CONFIG_COMMANDS.has(command.kind)) {
      if (versions.configRevision != null && versions.configRevision !== configRevision)
        throw conflict("Another administrator changed the settings. Refresh and retry; your input has been kept.");
      if (command.kind === "remove_site") visits = visitsReferencing(db, "plant", (command.siteId ?? "").trim());
      if (command.kind === "remove_company") visits = visitsReferencing(db, "company", (command.companyId ?? "").trim());
    } else {
      const target = command.id ? getVisit(db, command.id) : undefined;
      if (target) {
        if (versions.version != null && versions.version !== target.version)
          throw conflict("Another user changed this delivery. Refresh and retry; your input has been kept.");
        visits = workingSet(db, target, now);
      }
    }
    const before = new Map(visits.map((visit) => [visit.id, JSON.stringify(visit)]));
    let next: Operations;
    try {
      next = applyCommand(
        { ...config, revision: 0, visits, notifications: [], audit: [] },
        command,
        actor,
        now,
        emailConfigured,
      );
    } catch (error) {
      throw new HttpError(error instanceof Error ? error.message : "The operation could not be completed.");
    }
    for (const visit of next.visits)
      if (before.get(visit.id) !== JSON.stringify(visit)) writeVisit(db, visit, (visit.version ?? 0) + 1);
    for (const notification of next.notifications) insertNotification(db, notification);
    appendAudit(db, next.audit);
    const nextConfig = configOf(next);
    if (JSON.stringify(nextConfig) !== JSON.stringify(config)) saveConfig(db, nextConfig, configRevision + 1);
    recordChange(db);
  });
}
