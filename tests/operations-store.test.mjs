import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import ts from "typescript";

const source = (name) =>
  ts.transpileModule(fs.readFileSync(new URL("../lib/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const uri = (text) => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const sqlite = JSON.stringify(import.meta.resolve("better-sqlite3"));
const errorURI = uri(source("http-error"));
const operationsURI = uri(source("operations").replace('"./truck-queue"', JSON.stringify(uri(source("truck-queue")))));
const model = await import(operationsURI);

let instance = 0;
// blob-storage keeps one connection per module instance, so each database gets its own copy of both modules.
async function open(path) {
  process.env.DATABASE_PATH = path;
  const tag = "\n// instance " + ++instance + "\n";
  const blobURI = uri(source("blob-storage").replace('"./http-error"', JSON.stringify(errorURI)).replace('"better-sqlite3"', sqlite) + tag);
  const store = await import(
    uri(
      source("operations-store")
        .replace('"./blob-storage"', JSON.stringify(blobURI))
        .replace('"./http-error"', JSON.stringify(errorURI))
        .replace('"./operations"', JSON.stringify(operationsURI)) + tag,
    )
  );
  const db = await store.opsDb();
  delete process.env.DATABASE_PATH;
  return { store, db };
}
async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), "smf-ops-store-"));
  t.after(() => rm(dir, { recursive: true, force: true }).catch(() => {}));
  return dir;
}

const DATE = "2026-09-08";
const NOW = "2026-09-08T02:00:00.000Z";
const admin = { email: "admin@example.com", name: "Admin", isAdmin: true, role: "admin", plant: "ALL", direction: "both" };
const operator = (plant) => ({ email: "op-" + plant + "@example.com", name: "Operator", isAdmin: false, role: "operator", plant, direction: "both" });
const line = (material, quantity, extra = {}) => ({
  document: "DOC-" + material,
  type: "PO",
  item: "10",
  material,
  description: "Product " + material,
  quantity,
  unit: "KG",
  ...extra,
});
let sequence = 0;
function makeVisit(overrides = {}) {
  const lines = overrides.lines ?? [line("RM-" + ++sequence, 10000)];
  return {
    id: "V-" + ++sequence,
    date: DATE,
    company: "1000",
    plant: "PAG",
    time: "08:00",
    direction: "inbound",
    origin: "Supplier",
    plate: "",
    driver: "",
    carrier: "",
    lines,
    expectedKg: lines.reduce((sum, item) => sum + item.quantity, 0),
    stage: "scheduled",
    ticket: null,
    arrivedAt: null,
    holdReason: "",
    readings: [],
    productTickets: model.createProductTickets(lines),
    activeTicket: 0,
    result: null,
    decision: null,
    token: model.newToken(),
    tokenExpires: "2099-01-01T00:00:00.000Z",
    events: [],
    ...overrides,
  };
}
const waiting = (overrides = {}) =>
  makeVisit({ stage: "waiting", plate: "PLT " + ++sequence, driver: "Driver", arrivedAt: "2026-09-08T01:00:00.000Z", ticket: 1, ...overrides });
function seed({ store, db }, ...visits) {
  store.writeTransaction(db, () => visits.forEach((visit) => store.writeVisit(db, visit, 1)));
}
const apply = ({ store, db }, command, actor = admin, versions = {}, now = NOW) =>
  store.applyAndSave(db, command, actor, now, false, versions);
const stored = ({ store, db }, id) => store.getVisit(db, id);
const status = (code) => (error) => error.status === code;

test("the old single record is copied into tables once, backed up first and left untouched", async (t) => {
  const dir = await folder(t);
  const path = join(dir, "app.db");
  const legacy = model.createOperations(DATE, admin.email);
  const dup = (id, document, stage) =>
    makeVisit({ id, stage, time: "09:00", plate: "IMP 100", lines: [line("RM-" + document, 1000, { document })] });
  legacy.visits = [waiting({ id: "KEEP-1" }), dup("IMP-A", "A", "scheduled"), dup("IMP-B", "B", "waiting")];
  legacy.notifications = [{ id: "N-1", visitId: "KEEP-1", to: [], subject: "s", body: "b", status: "no_recipients", createdAt: NOW, detail: "" }];
  legacy.audit = [{ at: NOW, by: admin.email, text: "Legacy settings change" }];
  legacy.revision = 41;
  legacy.schemaVersion = 6;
  const raw = JSON.stringify(legacy);
  const setup = new Database(path);
  setup.exec("CREATE TABLE blobs (key TEXT PRIMARY KEY, data TEXT NOT NULL, etag TEXT NOT NULL)");
  setup.prepare("INSERT INTO blobs VALUES ('operations', ?, 'etag-1')").run(raw);
  setup.close();

  const first = await open(path);
  const view = first.store.viewFor(first.db, admin, DATE);
  assert.deepEqual(view.visits.map((v) => v.id).sort(), ["IMP-B", "KEEP-1"]);
  assert.deepEqual(stored(first, "IMP-B").lines.map((l) => l.document), ["B", "A"]);
  assert.ok(view.visits.every((v) => v.version === 1));
  assert.equal(view.revision, 41);
  assert.equal(view.configRevision, 1);
  assert.equal(view.schemaVersion, 7);
  assert.deepEqual(view.notifications.map((n) => n.id), ["N-1"]);
  assert.deepEqual(view.audit.map((e) => e.text), ["Legacy settings change"]);
  assert.equal(first.db.prepare("SELECT data FROM blobs WHERE key = 'operations'").get().data, raw);
  const backups = fs.readdirSync(join(dir, "backups"));
  assert.equal(backups.length, 1);
  assert.match(backups[0], /^pre-tables-.*\.db$/);

  const second = await open(path);
  assert.equal(second.db.prepare("SELECT COUNT(*) AS n FROM visits").get().n, 2);
  assert.equal(fs.readdirSync(join(dir, "backups")).length, 1);
});

test("a new database starts with default settings and no trucks", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const view = ctx.store.viewFor(ctx.db, admin, DATE);
  assert.equal(view.visits.length, 0);
  assert.equal(view.revision, 0);
  assert.ok(view.sites.some((site) => site.id === "PAG"));
  assert.ok(view.rules["company:1000:inbound"]);
});

test("operators on different trucks no longer block each other; stale edits of the same truck or settings still conflict", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const a = waiting({ plant: "PAG" });
  const b = waiting({ plant: "CEB", company: "1000" });
  seed(ctx, a, b);
  apply(ctx, { kind: "hold", id: a.id, reason: "Paperwork" }, operator("PAG"), { version: 1 });
  apply(ctx, { kind: "hold", id: b.id, reason: "Paperwork" }, operator("CEB"), { version: 1 });
  assert.equal(stored(ctx, a.id).stage, "held");
  assert.equal(stored(ctx, a.id).version, 2);
  assert.equal(stored(ctx, b.id).stage, "held");
  assert.throws(() => apply(ctx, { kind: "resume", id: a.id }, admin, { version: 1 }), status(409));
  assert.equal(stored(ctx, a.id).stage, "held");
  apply(ctx, { kind: "resume", id: a.id }, admin, { version: 2 });
  assert.equal(stored(ctx, a.id).stage, "waiting");

  const rule = { unit: "percent", shortage: 2, excess: 2, version: 1 };
  const settings = { kind: "settings", company: "1000", level: "plant", plant: "PAG", direction: "inbound", rule };
  apply(ctx, settings, admin, { configRevision: 1 });
  assert.equal(ctx.store.loadConfig(ctx.db).configRevision, 2);
  assert.throws(() => apply(ctx, settings, admin, { configRevision: 1 }), status(409));
  apply(ctx, { kind: "hold", id: a.id, reason: "Again" }, admin, { version: 3, configRevision: 1 });
  assert.equal(stored(ctx, a.id).stage, "held");
  assert.equal(ctx.store.changeSeq(ctx.db), 5);
});

test("queue rules still see the site's other trucks stored in separate rows", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const calledOutbound = waiting({ direction: "outbound", stage: "called" });
  const olderActive = waiting({ date: "2026-09-01", stage: "handling", plate: "NEX 4296", arrivedAt: "2026-09-01T01:00:00.000Z" });
  const doneToday = waiting({ stage: "completed", ticket: 5, arrivedAt: "2026-09-08T00:30:00.000Z" });
  const otherSite = waiting({ plant: "CEB", stage: "called", ticket: 9 });
  const arriving = makeVisit();
  seed(ctx, calledOutbound, olderActive, doneToday, otherSite, arriving);

  assert.throws(() => apply(ctx, { kind: "checkin", id: arriving.id, plate: "nex-4296", driver: "D" }), /already active/);
  apply(ctx, { kind: "checkin", id: arriving.id, plate: "NEW 2000", driver: "D" });
  assert.equal(stored(ctx, arriving.id).ticket, 6);
  assert.throws(() => apply(ctx, { kind: "call", id: arriving.id }), /currently called/);
  assert.equal(stored(ctx, calledOutbound.id).version, 1, "untouched trucks keep their version");

  assert.throws(() => apply(ctx, { kind: "remove_site", siteId: "PAG" }), /active deliveries/);
  apply(ctx, { kind: "remove_site", siteId: "DAV" });
  assert.equal(ctx.store.loadConfig(ctx.db).config.sites.some((site) => site.id === "DAV"), false);
});

test("the screen gets unfinished trucks plus the last 7 days, scoped to the user's site", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const tooOld = makeVisit({ stage: "completed", date: "2026-08-31" });
  const sevenDays = makeVisit({ stage: "completed", date: "2026-09-01" });
  const oldRejected = makeVisit({ stage: "rejected", date: "2026-08-01" });
  const future = makeVisit({ date: "2026-09-20" });
  const cebu = waiting({ plant: "CEB" });
  seed(ctx, tooOld, sevenDays, oldRejected, future, cebu);
  ctx.store.writeTransaction(ctx.db, () => {
    for (const visit of [tooOld, sevenDays])
      ctx.store.insertNotification(ctx.db, { id: "N-" + visit.id, visitId: visit.id, to: [], subject: "", body: "", status: "pending", createdAt: NOW, detail: "" });
    ctx.store.appendAudit(ctx.db, Array.from({ length: 60 }, (_, i) => ({ at: NOW, by: admin.email, text: "Change " + i })));
  });

  const all = ctx.store.viewFor(ctx.db, admin, DATE);
  assert.deepEqual(all.visits.map((v) => v.id), [sevenDays.id, oldRejected.id, future.id, cebu.id]);
  assert.deepEqual(all.notifications.map((n) => n.id), ["N-" + sevenDays.id]);
  assert.equal(all.audit.length, 50);
  assert.equal(all.audit.at(-1).text, "Change 59");
  assert.equal(all.audit[0].text, "Change 10");

  const pag = ctx.store.viewFor(ctx.db, operator("PAG"), DATE);
  assert.ok(pag.visits.every((v) => v.plant === "PAG"));
  assert.equal(pag.visits.length, 3);
  assert.equal(ctx.store.boardState(ctx.db, DATE).visits.length, 4);
});

test("tracking finds a truck by its pass and counts only trucks ahead in the same queue", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const ahead = waiting({ arrivedAt: "2026-09-08T00:10:00.000Z", ticket: 1 });
  const mine = waiting({ arrivedAt: "2026-09-08T00:20:00.000Z", ticket: 2 });
  const otherDirection = waiting({ direction: "outbound", arrivedAt: "2026-09-08T00:05:00.000Z" });
  seed(ctx, ahead, mine, otherDirection);
  const state = ctx.store.trackingState(ctx.db, mine.token);
  assert.equal(model.driverView(state, mine.token).ahead, 1);
  assert.equal(ctx.store.trackingState(ctx.db, "f".repeat(48)), null);
  apply(ctx, { kind: "renew_qr", id: mine.id });
  assert.equal(ctx.store.trackingState(ctx.db, mine.token), null);
  assert.ok(ctx.store.trackingState(ctx.db, stored(ctx, mine.id).token));
});

test("a weight exception stores a notification and settings changes are audited", async (t) => {
  const ctx = await open(join(await folder(t), "app.db"));
  const v = makeVisit({ stage: "first_weigh", plate: "EXC 1000", driver: "D" });
  seed(ctx, v);
  const reading = (kg) => ({ kg, at: NOW, source: "manual", by: admin.email, device: "Manual", reason: "Display" });
  apply(ctx, { kind: "capture", id: v.id, reading: reading(30000) });
  apply(ctx, { kind: "handling_done", id: v.id });
  apply(ctx, { kind: "capture", id: v.id, reading: reading(10000) });
  assert.equal(stored(ctx, v.id).stage, "approval");
  assert.equal(stored(ctx, v.id).version, 4);
  const view = ctx.store.viewFor(ctx.db, admin, DATE);
  assert.equal(view.notifications.length, 1);
  assert.equal(view.notifications[0].visitId, v.id);
  apply(ctx, { kind: "add_material", materialCode: "RM-NEW", materialDescription: "New material" });
  assert.match(ctx.store.viewFor(ctx.db, admin, DATE).audit.at(-1).text, /RM-NEW/);
  assert.throws(() => apply(ctx, { kind: "approve", id: v.id, reason: "ok" }, operator("PAG")), /authorized supervisor/);
});

test("the rollback script rebuilds the single record and the next start copies it again", async (t) => {
  const dir = await folder(t);
  const path = join(dir, "app.db");
  const first = await open(path);
  const v = waiting();
  seed(first, v);
  apply(first, { kind: "hold", id: v.id, reason: "Before rollback" });
  const seq = first.store.changeSeq(first.db);

  const script = fileURLToPath(new URL("../scripts/rollback-operations-tables.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script], { env: { ...process.env, DATABASE_PATH: path }, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Rolled back 1 deliveries/);
  const blob = JSON.parse(first.db.prepare("SELECT data FROM blobs WHERE key = 'operations'").get().data);
  assert.equal(blob.revision, seq + 1);
  assert.equal(blob.visits[0].stage, "held");
  assert.equal("version" in blob.visits[0], false);
  assert.equal(first.db.prepare("SELECT COUNT(*) AS n FROM visits").get().n, 0);
  assert.equal(fs.readdirSync(join(dir, "backups")).filter((name) => name.startsWith("pre-rollback-")).length, 1);

  const again = await open(path);
  assert.equal(stored(again, v.id).stage, "held");
  assert.equal(again.store.changeSeq(again.db), seq + 1);
});

test("scale devices map to an existing site, ignore case and survive a reopen", async (t) => {
  const path = join(await folder(t), "app.db");
  const { store, db } = await open(path);
  assert.throws(() => store.saveScaleDevice(db, "SCALE-01", "NOPE", admin.email), /existing site/);
  store.saveScaleDevice(db, " Scale-01 ", "PAG", admin.email);
  store.saveScaleDevice(db, "SCALE-01", "CEB", admin.email);
  assert.equal(store.scaleDevicePlant(db, "scale-01"), "CEB");
  assert.equal(store.listScaleDevices(db).length, 1);
  db.close();

  const again = await open(path);
  assert.equal(again.store.scaleDevicePlant(again.db, "SCALE-01"), "CEB");
  again.store.removeScaleDevice(again.db, "scale-01");
  assert.equal(again.store.scaleDevicePlant(again.db, "SCALE-01"), undefined);
  again.db.close();
});
