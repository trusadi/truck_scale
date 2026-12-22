import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import QRCode from "qrcode";
const compile = (file) =>
  ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
const uri = (source) =>
  "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const model = await import(
  uri(
    compile("../lib/operations.ts").replace(
      '"./truck-queue"',
      JSON.stringify(uri(compile("../lib/truck-queue.ts"))),
    ),
  )
);

const owner = {
  email: "owner@example.com",
  name: "Administrator",
  isAdmin: true,
  role: "admin",
  plant: "ALL",
  direction: "both",
};
const person = (role, plant, direction) => ({
  email: role + "-" + plant + "@example.com",
  name: role,
  isAdmin: false,
  role,
  plant,
  direction,
});
const at = "2026-09-08T02:00:00.000Z";
const DATE = "2026-09-08";

const line = (material, quantity, extra = {}) => ({
  document: "45000" + material.replace(/\D/g, ""),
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
  const lines = overrides.lines ?? [line("RM-100", 10000)];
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
const waiting = (arrivedAt, ticket, overrides = {}) =>
  makeVisit({
    stage: "waiting",
    plate: "PLT " + ++sequence,
    driver: "Driver",
    arrivedAt,
    ticket,
    ...overrides,
  });
function stateWith(...visits) {
  const s = model.createOperations(DATE, owner.email);
  s.visits = visits;
  return s;
}
const run = (s, cmd, actor = owner, now = at) =>
  model.applyCommand(s, cmd, actor, now);
const find = (s, id) => s.visits.find((v) => v.id === id);
const reading = (kg, actor = owner) => ({
  kg,
  at,
  source: "manual",
  by: actor.email,
  device: "Test display",
  reason: "Read from scale display",
});
const capture = (s, id, kg, actor = owner) =>
  run(s, { kind: "capture", id, reading: reading(kg, actor) }, actor);
const checkin = (s, id, plate, now = at) =>
  run(s, { kind: "checkin", id, plate, driver: "Driver" }, owner, now);

test("a total packaging weight on a single-ticket visit replaces bags x packaging weight", () => {
  const site = { sites: [{ id: "PAG", company: "C", label: "P", netOfPackaging: true }], materialCatalog: [{ code: "M1", packagingWeight: 0.5 }] };
  const mk = (printDefaults, tickets = 1) => ({ plant: "PAG", printDefaults, productTickets: Array(tickets).fill({}) });
  const base = { drNo: "", invoice: "", quantities: ["380"], packagingWeights: [""] };
  assert.equal(model.packagingKgFor(site, mk(base), { material: "M1" }, 0), 190);
  assert.equal(model.packagingKgFor(site, mk({ ...base, totalPackagingKg: "250.5" }), { material: "M1" }, 0), 250.5);
  assert.equal(model.packagingKgFor(site, mk({ ...base, totalPackagingKg: "250.5" }, 2), { material: "M1" }, 0), 190); // only for a single ticket
  assert.equal(model.packagingKgFor(site, mk({ ...base, quantities: [], totalPackagingKg: "300" }), { material: "M1" }, 0), 300); // no bags needed
  assert.equal(model.packagingKgFor(site, mk({ ...base, totalPackagingKg: "0" }), { material: "M1" }, 0), 190);
  assert.equal(model.packagingKgFor({ ...site, sites: [{ ...site.sites[0], netOfPackaging: false }] }, mk({ ...base, totalPackagingKg: "300" }), { material: "M1" }, 0), 0);
});

test("tolerance uses net of packaging when packaging weight is passed", () => {
  const rule = { unit: "kg", shortage: 50, excess: 50, version: 1 };
  // net 10,200 is outside +-50 of 10,000, but 10,200 - 190 packaging = 10,010 is inside.
  assert.equal(model.compareWeight(20200, 10000, 10000, rule, at).within, false);
  const r = model.compareWeight(20200, 10000, 10000, rule, at, 190);
  assert.equal(r.within, true);
  assert.equal(r.variance, 10);
  assert.equal(r.net, 10200);
  assert.equal(r.packagingKg, 190);
  assert.equal(model.compareWeight(20200, 10000, 10000, rule, at, 0).packagingKg, undefined);
  const site = { sites: [{ id: "PAG", company: "C", label: "P", netOfPackaging: true }], materialCatalog: [{ code: "M1", packagingWeight: 0.5 }] };
  const visit = { plant: "PAG", productTickets: [{}], printDefaults: { drNo: "", invoice: "", quantities: ["380"], packagingWeights: [""] } };
  assert.equal(model.packagingKgFor(site, visit, { material: "m1" }, 0), 190);
  assert.equal(model.packagingKgFor({ ...site, sites: [{ ...site.sites[0], netOfPackaging: false }] }, visit, { material: "M1" }, 0), 0);
});

test("tolerance hierarchy honours the material type at every level", () => {
  const visit = { company: "1000", plant: "PAG", direction: "inbound" };
  const mk = (level, extra, excess) => [model.toleranceRuleKey({ level, company: "1000", plant: level === "company" ? undefined : "PAG", direction: "inbound", ...extra }), { unit: "percent", shortage: 1, excess, version: 1 }];
  const rules = Object.fromEntries([mk("company", {}, 1), mk("company", { materialType: "FG" }, 2), mk("plant", {}, 3), mk("plant", { materialType: "RM" }, 4), mk("material", { material: "M1" }, 5)]);
  const pick = (material, type) => model.resolveTolerance({ rules }, visit, material, type);
  assert.equal(pick("M1", "FG").excess, 5); // material rule beats plant and company
  assert.equal(pick("M2", "RM").excess, 4); // plant + RM beats plant (all types)
  assert.equal(pick("M2", "RM").appliedLabel, "PAG · RM");
  assert.equal(pick("M2", "FG").excess, 3); // no plant FG rule: plant (all types) beats company FG
  assert.equal(pick("M2", undefined).excess, 3);
  delete rules[model.toleranceRuleKey({ level: "plant", company: "1000", plant: "PAG", direction: "inbound" })];
  assert.equal(pick("M2", "FG").excess, 2); // falls to company FG
  assert.equal(pick("M2", "RM").excess, 4);
  assert.equal(pick("M2", undefined).excess, 1);
  assert.ok(!model.toleranceRuleKey({ level: "company", company: "1000", direction: "inbound" }).endsWith(":FG"));
});

test("net cargo comparison, inclusive limits, units and invalid references", () => {
  const rule = { unit: "percent", shortage: 1, excess: 2, version: 3 };
  assert.equal(model.compareWeight(19900, 10000, 10000, rule, at).within, true);
  assert.equal(model.compareWeight(20200, 10000, 10000, rule, at).within, true);
  assert.equal(model.compareWeight(19899.99, 10000, 10000, rule, at).within, false);
  assert.equal(model.compareWeight(20200.01, 10000, 10000, rule, at).within, false);
  assert.equal(
    model.compareWeight(20050, 10000, 10000, { ...rule, unit: "kg", shortage: 25, excess: 50 }, at).within,
    true,
  );
  for (const args of [
    [10000, 10001, 9000],
    [20000, 10000, 0],
    [NaN, 10000, 9000],
  ])
    assert.throws(() => model.compareWeight(...args, rule, at));
});

test("queue tickets count per site and direction, and restart at 06:00 Manila time", () => {
  const pagIn = [1, 2, 3, 4, 5, 6].map(() => makeVisit());
  const pagOut = makeVisit({ direction: "outbound" });
  const cebIn = makeVisit({ plant: "CEB" });
  let s = stateWith(...pagIn, pagOut, cebIn);
  s = checkin(s, pagIn[0].id, "AAA 1001", "2026-09-08T00:00:00.000Z");
  s = checkin(s, pagIn[1].id, "AAA 1002", "2026-09-08T09:00:00.000Z");
  s = checkin(s, pagOut.id, "AAA 1003", "2026-09-08T09:00:00.000Z");
  s = checkin(s, cebIn.id, "AAA 1004", "2026-09-08T09:00:00.000Z");
  assert.equal(find(s, pagIn[0].id).ticket, 1);
  assert.equal(find(s, pagIn[1].id).ticket, 2);
  assert.equal(find(s, pagOut.id).ticket, 1);
  assert.equal(find(s, cebIn.id).ticket, 1);
  assert.equal(find(s, pagIn[0].id).stage, "waiting");
  assert.equal(find(s, pagIn[0].id).arrivedAt, "2026-09-08T00:00:00.000Z");
  assert.equal(model.ticket(find(s, pagIn[1].id)), "I-PAG-0002");
  assert.equal(model.ticket(find(s, pagOut.id)), "O-PAG-0001");

  // 00:30 and 05:59 Manila time on 9 Sept still belong to the 8 Sept operating day.
  s = checkin(s, pagIn[2].id, "AAA 1005", "2026-09-08T16:30:00.000Z");
  s = checkin(s, pagIn[3].id, "AAA 1006", "2026-09-08T21:59:00.000Z");
  assert.equal(find(s, pagIn[2].id).ticket, 3);
  assert.equal(find(s, pagIn[3].id).ticket, 4);
  // 06:00 Manila time starts a new operating day.
  s = checkin(s, pagIn[4].id, "AAA 1007", "2026-09-08T22:00:00.000Z");
  s = checkin(s, pagIn[5].id, "AAA 1008", "2026-09-08T23:00:00.000Z");
  assert.equal(find(s, pagIn[4].id).ticket, 1);
  assert.equal(find(s, pagIn[5].id).ticket, 2);

  assert.throws(() => checkin(s, pagIn[0].id, "AAA 1009"), /current process step/);
});

test("check-in requires a usable plate and driver, and blocks a plate already active at the site", () => {
  const active = waiting("2026-09-08T01:00:00.000Z", 1, { plate: "NEX 4296" });
  const inApproval = makeVisit({ stage: "approval", plate: "APR 5000" });
  const finished = makeVisit({ stage: "completed", plate: "OLD 7000" });
  const otherSite = waiting("2026-09-08T01:00:00.000Z", 1, { plant: "CEB", plate: "CEB 8000" });
  const next = makeVisit();
  const s = stateWith(active, inApproval, finished, otherSite, next);
  assert.throws(() => checkin(s, next.id, "nex-4296"), /already active/);
  assert.throws(() => checkin(s, next.id, "apr5000"), /already active/);
  assert.throws(() => checkin(s, next.id, "AB-1"), /valid truck plate/);
  assert.throws(
    () => run(s, { kind: "checkin", id: next.id, plate: "GOOD 123", driver: "  " }),
    /valid truck plate and driver/,
  );
  assert.equal(find(checkin(s, next.id, "OLD 7000"), next.id).plate, "OLD 7000");
  assert.equal(find(checkin(s, next.id, "ceb 8000"), next.id).plate, "CEB 8000");
});

test("calling follows arrival order, one truck per site at a time, and hold keeps arrival priority", () => {
  const first = waiting("2026-09-08T01:00:00.000Z", 2);
  const second = waiting("2026-09-08T01:05:00.000Z", 1);
  const outbound = waiting("2026-09-08T00:30:00.000Z", 1, { direction: "outbound" });
  const cebu = waiting("2026-09-08T01:00:00.000Z", 1, { plant: "CEB" });
  let s = stateWith(first, second, outbound, cebu);

  assert.equal(model.nextWaiting(s, "PAG", DATE, "inbound").id, first.id);
  assert.throws(() => run(s, { kind: "call", id: second.id }), /first truck/);
  s = run(s, { kind: "call", id: first.id });
  assert.equal(find(s, first.id).stage, "called");
  assert.throws(() => run(s, { kind: "call", id: outbound.id }), /currently called/);
  s = run(s, { kind: "call", id: cebu.id });
  assert.equal(find(s, cebu.id).stage, "called");

  assert.throws(() => run(s, { kind: "hold", id: first.id, reason: " " }), /hold reason/);
  s = run(s, { kind: "hold", id: first.id, reason: "Check documents" });
  assert.equal(find(s, first.id).stage, "held");
  assert.equal(model.nextWaiting(s, "PAG", DATE, "inbound").id, second.id);
  s = run(s, { kind: "call", id: second.id });
  s = run(s, { kind: "send", id: second.id });
  assert.equal(find(s, second.id).stage, "first_weigh");

  s = run(s, { kind: "resume", id: first.id });
  assert.equal(find(s, first.id).stage, "waiting");
  assert.equal(find(s, first.id).holdReason, "");
  assert.equal(model.nextWaiting(s, "PAG", DATE, "inbound").id, first.id);
  assert.deepEqual(
    find(s, first.id).events.map((e) => [e.by, e.text.split(":")[0]]),
    [
      [owner.email, "Called to the weighbridge"],
      [owner.email, "Placed on hold"],
      [owner.email, "Returned to queue with original arrival priority"],
    ],
  );
  assert.throws(() => run(s, { kind: "send", id: first.id }), /current process step/);
});

test("inbound multi-product weighing, variance approval and gate exit keep each product's original tolerance", () => {
  const v = makeVisit({ stage: "first_weigh", lines: [line("RM-100", 18000), line("RM-200", 7200)] });
  let s = stateWith(v);
  s = run(s, {
    kind: "settings",
    company: "1000",
    level: "material",
    plant: "PAG",
    material: "RM-200",
    direction: "inbound",
    rule: { unit: "kg", shortage: 50, excess: 50, version: 1 },
  });

  s = capture(s, v.id, 35000);
  assert.equal(find(s, v.id).stage, "handling");
  assert.throws(() => capture(s, v.id, 10000), /current process step/);
  s = run(s, { kind: "handling_done", id: v.id });
  s = capture(s, v.id, 17000);
  assert.equal(find(s, v.id).productTickets[0].result.net, 18000);
  assert.equal(find(s, v.id).productTickets[0].result.within, true);
  assert.equal(find(s, v.id).stage, "handling");
  assert.equal(find(s, v.id).activeTicket, 1);
  s = run(s, { kind: "handling_done", id: v.id });
  s = capture(s, v.id, 10000);

  let visit = find(s, v.id);
  assert.equal(visit.productTickets[1].result.net, 7000);
  assert.equal(visit.productTickets[1].result.rule.appliedLevel, "material");
  assert.equal(visit.productTickets[1].result.within, false);
  assert.equal(visit.result.net, 25000);
  assert.equal(visit.result.expected, 25200);
  assert.equal(visit.result.gross, 35000);
  assert.equal(visit.result.tare, 10000);
  assert.equal(visit.stage, "approval");
  assert.equal(visit.readings.length, 3);
  assert.equal(s.notifications.length, 1);
  assert.equal(s.notifications[0].visitId, v.id);
  assert.equal(s.notifications[0].status, "not_configured");
  assert.deepEqual(s.notifications[0].to, [owner.email]);

  s = run(s, {
    kind: "settings",
    company: "1000",
    level: "plant",
    plant: "PAG",
    direction: "inbound",
    rule: { unit: "percent", shortage: 10, excess: 10, version: 1 },
  });
  visit = find(s, v.id);
  assert.equal(visit.productTickets[0].result.rule.excess, 1);
  assert.equal(visit.productTickets[1].result.rule.excess, 50);
  assert.equal(visit.result.within, false);

  assert.throws(() => run(s, { kind: "complete", id: v.id }), /current process step/);
  assert.throws(() => run(s, { kind: "approve", id: v.id, reason: "" }), /reason/);
  s = run(s, { kind: "approve", id: v.id, reason: "Supporting documents verified" });
  assert.equal(find(s, v.id).stage, "cleared");
  assert.equal(find(s, v.id).decision.by, owner.email);
  assert.equal(find(s, v.id).decision.outcome, "approved");
  assert.throws(() => run(s, { kind: "reject", id: v.id, reason: "Too late" }), /current process step/);
  s = run(s, { kind: "complete", id: v.id });
  assert.equal(find(s, v.id).stage, "completed");
});

test("outbound weighs empty first and clears a delivery within tolerance", () => {
  const v = makeVisit({ direction: "outbound", stage: "first_weigh", lines: [line("FG-1", 7000), line("FG-2", 5000)] });
  let s = stateWith(v);
  s = capture(s, v.id, 9400);
  s = run(s, { kind: "handling_done", id: v.id });
  s = capture(s, v.id, 16400);
  assert.equal(find(s, v.id).productTickets[0].result.net, 7000);
  s = run(s, { kind: "handling_done", id: v.id });
  s = capture(s, v.id, 21400);
  const visit = find(s, v.id);
  assert.equal(visit.productTickets[1].result.net, 5000);
  assert.equal(visit.result.tare, 9400);
  assert.equal(visit.result.gross, 21400);
  assert.equal(visit.result.net, 12000);
  assert.equal(visit.stage, "cleared");
  assert.equal(s.notifications.length, 0);
});

test("rejected deliveries can be re-scaled by an operator for their site, but not by a planner, which keeps the initial truck weight and clears the product weighing", () => {
  const v = makeVisit({ stage: "first_weigh" });
  let s = stateWith(v);
  s = capture(s, v.id, 30000);
  s = run(s, { kind: "handling_done", id: v.id });
  s = capture(s, v.id, 10000);
  assert.equal(find(s, v.id).stage, "approval");
  s = run(s, { kind: "reject", id: v.id, reason: "Load must be corrected" });
  assert.equal(find(s, v.id).stage, "rejected");
  assert.throws(() => run(s, { kind: "complete", id: v.id }), /current process step/);
  assert.throws(
    () => run(s, { kind: "rescale", id: v.id }, person("planner", "PAG", "both")),
    /not authorized/,
  );
  assert.throws(
    () => run(s, { kind: "rescale", id: v.id }, person("operator", "CEB", "both")),
    /not authorized/,
  );
  s = run(s, { kind: "rescale", id: v.id }, person("operator", "PAG", "inbound"));
  const visit = find(s, v.id);
  assert.equal(visit.stage, "second_weigh");
  assert.equal(visit.readings.length, 1);
  assert.equal(visit.readings[0].kg, 30000);
  assert.equal(visit.result, null);
  assert.equal(visit.decision, null);
  assert.equal(visit.activeTicket, 0);
  assert.ok(visit.productTickets.every((item) => item.result === null));
  // Only the product weighing is repeated, and it is judged against the kept initial weight.
  s = capture(s, v.id, 20000);
  assert.equal(find(s, v.id).result.net, 10000);
  assert.equal(find(s, v.id).readings.length, 2);
});

test("a scheduled delivery can be rejected before check-in and checked in back", () => {
  const v = makeVisit({ stage: "scheduled" });
  let s = stateWith(v);
  assert.throws(() => run(s, { kind: "cancel_delivery", id: v.id, reason: "  " }), /reason/);
  assert.throws(() => run(s, { kind: "cancel_delivery", id: v.id, reason: "No show" }, person("operator", "CEB", "both")), /not authorized/);
  s = run(s, { kind: "cancel_delivery", id: v.id, reason: "Supplier cancelled" });
  assert.equal(find(s, v.id).stage, "cancelled");
  assert.equal(find(s, v.id).cancelReason, "Supplier cancelled");
  assert.throws(() => checkin(s, v.id, "ABC 1234"), /current process step/);
  assert.throws(() => run(s, { kind: "cancel_delivery", id: v.id, reason: "Again" }), /current process step/);
  s = run(s, { kind: "reinstate", id: v.id });
  assert.equal(find(s, v.id).stage, "scheduled");
  assert.equal(find(s, v.id).cancelReason, undefined);
  s = checkin(s, v.id, "ABC 1234");
  assert.equal(find(s, v.id).stage, "waiting");
  // Once checked in it can no longer be rejected this way.
  assert.throws(() => run(s, { kind: "cancel_delivery", id: v.id, reason: "Late" }), /current process step/);
  assert.throws(() => run(s, { kind: "reinstate", id: v.id }), /current process step/);
});

test("at most five notification recipients are allowed per site", () => {
  const admin = { ...person("admin", "ALL", "both"), isAdmin: true };
  let s = stateWith(makeVisit());
  const add = (n, plant) =>
    run(s, { kind: "add_recipient", email: `r${n}@x.com`, name: "R" + n, recipientPlant: plant, recipientDirection: "both" }, admin);
  for (let n = 1; n <= 5; n++) s = add(n, "PAG");
  assert.throws(() => add(6, "PAG"), /maximum of 5/);
  s = add(7, "CEB"); // another site is counted separately
  assert.equal(s.supervisors.filter((x) => x.plant === "PAG").length, 5);
});

test("weight capture validates the reading and the expected weight; direct deliveries take their own net", () => {
  const plain = makeVisit({ stage: "first_weigh", expectedKg: 0 });
  const direct = makeVisit({ stage: "first_weigh", expectedKg: 0, lines: [line("RM-300", 0, { type: "DD" })] });
  const ready = makeVisit({ stage: "first_weigh" });
  let s = stateWith(plain, direct, ready);
  assert.throws(() => capture(s, plain.id, 30000), /expected net cargo weight/);
  assert.throws(() => capture(s, ready.id, 200001), /200,000/);
  assert.throws(
    () => run(s, { kind: "capture", id: ready.id, reading: { ...reading(30000), reason: " " } }),
    /manually/,
  );
  s = capture(s, direct.id, 30000);
  s = run(s, { kind: "handling_done", id: direct.id });
  s = capture(s, direct.id, 12000);
  const visit = find(s, direct.id);
  assert.equal(visit.result.net, 18000);
  assert.equal(visit.result.expected, 18000);
  assert.equal(visit.result.variance, 0);
  assert.equal(visit.stage, "cleared");
});

test("roles and site/direction assignments are enforced independently of the UI", () => {
  const inbound = makeVisit({ stage: "approval" });
  const returned = makeVisit({ stage: "waiting", arrivedAt: at, ticket: 1, plate: "RET 1000", lines: [line("RM-400", 500, { type: "RD" })] });
  const s = stateWith(inbound, returned);
  const operator = person("operator", "PAG", "both");
  const planner = person("planner", "PAG", "both");
  const otherSupervisor = person("supervisor", "CEB", "inbound");
  const returnsClerk = person("operator", "PAG", "return");

  assert.throws(() => run(s, { kind: "approve", id: inbound.id, reason: "Accept" }, operator), /authorized supervisor/);
  assert.throws(() => run(s, { kind: "approve", id: inbound.id, reason: "Accept" }, otherSupervisor), /not authorized/);
  assert.throws(() => run(s, { kind: "call", id: returned.id }, planner), /not authorized/);
  assert.throws(() => run(s, { kind: "renew_qr", id: inbound.id }, returnsClerk), /not authorized/);
  assert.equal(find(run(s, { kind: "call", id: returned.id }, returnsClerk), returned.id).stage, "called");
  for (const kind of ["settings", "add_recipient", "add_material", "add_company", "add_site", "update_material"])
    assert.throws(() => run(s, { kind }, operator), /administrator/);
});

test("tolerance lookup prefers material, then site, then company, and settings bump versions", () => {
  const v = makeVisit();
  let s = stateWith(v);
  assert.equal(model.resolveTolerance(s, v, "RM-100").appliedLevel, "company");
  const setRule = (state, level, extra, rule) =>
    run(state, { kind: "settings", company: "1000", level, direction: "inbound", rule: { version: 1, ...rule }, ...extra });
  s = setRule(s, "plant", { plant: "PAG" }, { unit: "percent", shortage: 2, excess: 3 });
  assert.equal(model.resolveTolerance(s, v, "RM-100").appliedLevel, "plant");
  s = setRule(s, "material", { plant: "PAG", material: "RM-100" }, { unit: "kg", shortage: 25, excess: 40 });
  const resolved = model.resolveTolerance(s, v, "RM-100");
  assert.equal(resolved.appliedLevel, "material");
  assert.equal(resolved.excess, 40);
  assert.equal(model.resolveTolerance(s, v, "RM-999").appliedLevel, "plant");
  s = setRule(s, "plant", { plant: "PAG" }, { unit: "percent", shortage: 4, excess: 4 });
  assert.equal(s.rules["plant:1000:PAG:inbound"].version, 2);
  assert.equal(s.audit.length, 3);
  assert.throws(
    () => setRule(s, "plant", { plant: "PAG" }, { unit: "percent", shortage: 101, excess: 1 }),
    /cannot exceed 100/,
  );
  assert.throws(() => setRule(s, "plant", { plant: "CEB", company: "2000" }, { unit: "kg", shortage: 1, excess: 1 }), /valid company/);

  const process = structuredClone(s.processes["1000:inbound"]);
  process.steps.find((step) => step.id === "queue").label = "Security gate & document queue";
  process.steps.find((step) => step.id === "product_handling").enabled = false;
  process.steps.splice(1, 0, process.steps.pop());
  s = run(s, { kind: "settings", company: "1000", level: "company", direction: "inbound", rule: { unit: "percent", shortage: 2, excess: 2, version: 1 }, process });
  assert.equal(s.processes["1000:inbound"].version, 2);
  assert.equal(s.processes["1000:inbound"].steps[1].id, "gate_exit");
  assert.equal(s.processes["1000:inbound"].steps[0].label, "Security gate & document queue");
});

test("sites and company codes cannot be removed while any delivery references them", () => {
  const s = stateWith(makeVisit({ stage: "completed" }));
  assert.throws(() => run(s, { kind: "remove_site", siteId: "PAG" }), /active deliveries/);
  assert.throws(() => run(s, { kind: "remove_company", companyId: "1000" }), /active deliveries/);
  assert.equal(run(s, { kind: "remove_site", siteId: "DAV" }).sites.some((site) => site.id === "DAV"), false);
});

test("older saved data is upgraded and duplicate imported rows are combined once", () => {
  const imported = (id, document, stage = "scheduled") =>
    makeVisit({ id, stage, time: "09:00", plate: "imp 100", lines: [line("RM-" + document, 1000, { document })] });
  const legacy = stateWith(imported("IMP-1", "A"), imported("IMP-2", "B", "waiting"), imported("IMP-3", "C"));
  legacy.schemaVersion = 6;
  for (const visit of legacy.visits) delete visit.productTickets;
  const upgraded = model.normalizeOperations(legacy);
  assert.equal(upgraded.schemaVersion, 7);
  assert.equal(upgraded.visits.length, 1);
  const merged = upgraded.visits[0];
  assert.equal(merged.id, "IMP-2");
  assert.deepEqual(merged.lines.map((item) => item.document), ["B", "A", "C"]);
  assert.deepEqual(merged.productTickets.map((item) => item.sequence), [1, 2, 3]);
  assert.equal(merged.expectedKg, 3000);
  assert.ok(upgraded.materialCatalog.some((item) => item.code === "RM-A"));

  const current = stateWith(imported("IMP-4", "D"), imported("IMP-5", "E"));
  current.schemaVersion = 7;
  assert.equal(model.normalizeOperations(current).visits.length, 2);
});

test("tracking passes expose only driver progress, expire and rotate", async () => {
  const ahead = waiting("2026-09-08T01:00:00.000Z", 1);
  const mine = waiting("2026-09-08T01:10:00.000Z", 2);
  let s = stateWith(ahead, mine);
  const token = mine.token;
  assert.match(token, /^[a-f0-9]{48}$/);
  const view = model.driverView(s, token);
  assert.equal(view.ahead, 1);
  assert.equal(view.plate, mine.plate);
  assert.equal(view.ticket, "I-PAG-0002");
  for (const forbidden of ["expectedKg", "result", "email", "driver", "origin", "lines", "holdReason", "token"])
    assert.equal(Object.hasOwn(view, forbidden), false);
  assert.equal(model.driverView(s, token, new Date("2099-01-02").getTime()), null);
  s = run(s, { kind: "renew_qr", id: mine.id });
  assert.equal(model.driverView(s, token), null);
  const renewed = find(s, mine.id);
  assert.notEqual(renewed.token, token);
  assert.equal(new Date(renewed.tokenExpires).getTime() - new Date(at).getTime(), 7 * 86400000);
  const url = "https://truck-scale.example/track/" + renewed.token;
  assert.ok(QRCode.create(url, { errorCorrectionLevel: "M" }).modules.size > 21);
  assert.match(await QRCode.toString(url, { type: "svg", margin: 4 }), /<path/);
});

test("a gate guard cannot use the weighing screen", () => {
  const v = makeVisit({ stage: "first_weigh" });
  const s = stateWith(v);
  const guard = person("guard", "PAG", "both");
  assert.throws(() => capture(s, v.id, 30000, guard), /weighing screen/);
  assert.throws(() => run(s, { kind: "save_print_draft", id: v.id }, guard), /weighing screen/);
  assert.equal(find(capture(s, v.id, 30000), v.id).stage, "handling");
});
