import { COMPANIES, PLANTS } from "./truck-queue";

export type Direction = "inbound" | "outbound";
export type AccessDirection = Direction | "return" | "both";
export type Stage =
  | "scheduled"
  | "waiting"
  | "called"
  | "held"
  | "first_weigh"
  | "handling"
  | "second_weigh"
  | "approval"
  | "cleared"
  | "rejected"
  | "cancelled"
  | "completed";
export type Rule = {
  unit: "percent" | "kg";
  shortage: number;
  excess: number;
  version: number;
  appliedLevel?: ToleranceLevel | "mixed";
  appliedLabel?: string;
};
export type ToleranceLevel = "company" | "plant" | "material";
export type ToleranceSelector = {
  level: ToleranceLevel;
  company: string;
  plant?: string;
  material?: string;
  // Optional: a rule for one material type (FG or RM). Blank means it applies to every type.
  materialType?: MaterialType;
  direction: Direction | "return";
};
export type MaterialType = "RM" | "FG";
export type Reading = {
  kg: number;
  source: "manual" | "scale";
  at: string;
  by: string;
  device: string;
  reason: string;
  ticketId?: string;
  label?: string;
};
export type Result = {
  gross: number;
  tare: number;
  net: number;
  expected: number;
  variance: number;
  percent: number;
  within: boolean;
  min: number;
  max: number;
  rule: Rule;
  measuredAt: string;
  // Packaging deducted from net before the variance and tolerance check (sites with net of packaging on).
  packagingKg?: number;
};
export type GrossWeightCheck = {
  actual: number;
  expected: number;
  variance: number;
  percent: number;
  measuredAt: string;
};
export type Event = { at: string; text: string; by: string };
export type VisitLine = {
  document: string;
  type: "PO" | "STO" | "DO" | "RD" | "SH" | "RS" | "SO" | "DD";
  item: string;
  material: string;
  description: string;
  quantity: number;
  unit: string;
  materialType?: "RM" | "FG";
  expectedBags?: number;
  actualBags?: number;
};
export type ProductTicket = {
  id: string;
  sequence: number;
  line: VisitLine;
  expectedKg: number;
  result: Result | null;
};
export type ProcessStepId =
  | "queue"
  | "initial_weigh"
  | "product_handling"
  | "product_weighing"
  | "weight_check"
  | "approval"
  | "gate_exit";
export type ProcessStep = {
  id: ProcessStepId;
  label: string;
  enabled: boolean;
  required: boolean;
};
export type ProcessTemplate = {
  company: string;
  direction: Direction;
  version: number;
  steps: ProcessStep[];
};
export type Visit = {
  id: string;
  date: string;
  company: string;
  plant: string;
  time: string;
  direction: Direction;
  origin: string;
  plate: string;
  truckType?: string;
  driver: string;
  driverId?: string;
  helperName?: string;
  helperId?: string;
  contact?: string;
  carrier: string;
  lines: VisitLine[];
  expectedKg: number | null;
  expectedGrossKg?: number;
  grossWeightCheck?: GrossWeightCheck;
  stage: Stage;
  ticket: number | null;
  arrivedAt: string | null;
  holdReason: string;
  // Why a scheduled delivery was cancelled before check-in; cleared when it is reinstated.
  cancelReason?: string;
  heldFrom?: Stage;
  readings: Reading[];
  productTickets: ProductTicket[];
  activeTicket: number;
  result: Result | null;
  decision: {
    outcome: "approved" | "rejected";
    reason: string;
    by: string;
    at: string;
  } | null;
  token: string;
  tokenExpires: string;
  events: Event[];
  printDefaults?: { drNo: string; invoice: string; quantities: string[]; packagingWeights?: string[]; totalPackagingKg?: string };
  version?: number;
};
export type Supervisor = {
  email: string;
  name: string;
  plant: string;
  direction: Direction | "both";
};
export type Notification = {
  id: string;
  visitId: string;
  to: string[];
  subject: string;
  body: string;
  status:
    | "not_configured"
    | "pending"
    | "sending"
    | "sent"
    | "failed"
    | "unknown"
    | "no_recipients";
  createdAt: string;
  sentAt?: string;
  detail: string;
};
export type Operations = {
  schemaVersion: number;
  revision: number;
  createdAt: string;
  sampleDate: string;
  visits: Visit[];
  rules: Record<string, Rule>;
  processes: Record<string, ProcessTemplate>;
  companyCodes: { id: string; name: string }[];
  sites: { id: string; company: string; label: string; netOfPackaging?: boolean }[];
  materialCatalog: { code: string; description: string; packagingWeight?: number }[];
  supervisors: Supervisor[];
  emailEnabled: boolean;
  notifications: Notification[];
  audit: Event[];
};
export type Role = "admin" | "supervisor" | "operator" | "planner" | "guard";
export type Actor = {
  email: string;
  name: string;
  isAdmin: boolean;
  role: Role;
  plant: "ALL" | "PAG" | "CEB" | "DAV";
  direction: AccessDirection;
};
export const MAX_RECIPIENTS_PER_SITE = 5;
export const STAGES: Record<Stage, string> = {
  scheduled: "Scheduled",
  waiting: "Waiting",
  called: "Called",
  held: "On hold",
  first_weigh: "First weighing",
  handling: "Loading / unloading",
  second_weigh: "Product ticket weighing",
  approval: "Awaiting approval",
  cleared: "Cleared",
  rejected: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
};
export const flow: Stage[] = [
  "scheduled",
  "waiting",
  "first_weigh",
  "handling",
  "second_weigh",
  "cleared",
  "completed",
];
export const kg = (n: number | null | undefined) =>
  n == null
    ? "-"
    : new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 }).format(n);
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Manila",
  });
export const ticket = (v: Visit) =>
  v.ticket == null
    ? "Not checked in"
    : (v.direction === "inbound" ? "I-" : "O-") +
      v.plant + "-" +
      String(v.ticket).padStart(4, "0");
export const productTicket = (v: Visit, item: ProductTicket) =>
  ticket(v) + "-" + String(item.sequence).padStart(2, "0");
export const companyForPlant = (plant: string) =>
  PLANTS.find((item) => item.id === plant)?.company ?? COMPANIES[0].id;
export const expectedWeightForLine = (line: VisitLine) =>
  line.unit === "KG" ? line.quantity : line.quantity * 0.15;
export const processKey = (company: string, direction: Direction | "return") =>
  company + ":" + direction;
export function toleranceRuleKey(selector: ToleranceSelector) {
  // A type-specific rule ends in ":FG" / ":RM"; keys without a type are the existing all-types rules.
  const suffix = selector.materialType ? [selector.materialType] : [];
  if (selector.level === "company")
    return ["company", selector.company, selector.direction, ...suffix].join(":");
  if (selector.level === "plant")
    return [
      "plant",
      selector.company,
      selector.plant,
      selector.direction,
      ...suffix,
    ].join(":");
  return [
    "material",
    selector.company,
    selector.plant,
    selector.material,
    selector.direction,
    ...suffix,
  ].join(":");
}
export const ruleKey = (v: Pick<Visit, "company" | "plant" | "direction">) =>
  toleranceRuleKey({
    level: "plant",
    company: v.company,
    plant: v.plant,
    direction: v.direction,
  });
export function resolveTolerance(
  state: Pick<Operations, "rules">,
  visit: Pick<Visit, "company" | "plant" | "direction">,
  material: string | undefined,
  materialType?: MaterialType,
) {
  // Most specific first: material, then plant, then company. At each level the rule for the line's
  // material type is tried before the rule that covers every type.
  const selectors: ToleranceSelector[] = [];
  for (const level of ["material", "plant", "company"] as ToleranceLevel[])
    for (const type of materialType ? [materialType, undefined] : [undefined])
      selectors.push({
        level,
        company: visit.company,
        ...(level === "company" ? {} : { plant: visit.plant }),
        ...(level === "material" ? { material } : {}),
        ...(type ? { materialType: type } : {}),
        direction: visit.direction,
      });
  for (const selector of selectors) {
    const configured = state.rules[toleranceRuleKey(selector)];
    if (configured)
      return {
        ...configured,
        appliedLevel: selector.level,
        appliedLabel: (
          selector.level === "material"
            ? material + " · " + visit.plant
            : selector.level === "plant"
              ? visit.plant
              : visit.company) + (selector.materialType ? " · " + selector.materialType : ""),
      } satisfies Rule;
  }
  return {
    unit: "percent",
    shortage: 1,
    excess: 1,
    version: 1,
    appliedLevel: "company",
    appliedLabel: visit.company,
  } satisfies Rule;
}
export function standardProcess(
  company: string,
  direction: Direction,
): ProcessTemplate {
  return {
    company,
    direction,
    version: 1,
    steps: [
      { id: "queue", label: "Gate check-in & queue", enabled: true, required: true },
      {
        id: "initial_weigh",
        label: direction === "inbound" ? "Loaded truck weighing" : "Empty truck weighing",
        enabled: true,
        required: true,
      },
      {
        id: "product_handling",
        label: direction === "inbound" ? "Unload next product" : "Load next product",
        enabled: true,
        required: false,
      },
      {
        id: "product_weighing",
        label: "Product weighing tickets",
        enabled: true,
        required: true,
      },
      { id: "weight_check", label: "Weight check & clearance", enabled: true, required: true },
      { id: "approval", label: "Variance approval", enabled: true, required: false },
      { id: "gate_exit", label: "Gate exit", enabled: true, required: true },
    ],
  };
}
export function processFor(
  state: Pick<Operations, "processes">,
  visit: Pick<Visit, "company" | "direction">,
) {
  return (
    state.processes[processKey(visit.company, visit.direction)] ??
    standardProcess(visit.company, visit.direction)
  );
}
export function currentProcessStep(v: Pick<Visit, "stage">): ProcessStepId {
  if (["scheduled", "waiting", "called", "held"].includes(v.stage))
    return "queue";
  if (v.stage === "first_weigh") return "initial_weigh";
  if (v.stage === "handling") return "product_handling";
  if (v.stage === "second_weigh") return "product_weighing";
  if (v.stage === "approval" || v.stage === "rejected") return "approval";
  if (v.stage === "cleared" || v.stage === "completed") return "gate_exit";
  return "weight_check";
}
export const matchSupervisor = (
  s: Supervisor,
  v: Pick<Visit, "plant" | "direction">,
) =>
  (s.plant === "ALL" || s.plant === v.plant) &&
  (s.direction === "both" || s.direction === v.direction);
export const matchScope = (
  actor: Pick<Actor, "plant" | "direction">,
  v: Pick<Visit, "plant" | "direction" | "lines">,
) =>
  (actor.plant === "ALL" || actor.plant === v.plant) &&
  (actor.direction === "both" ||
    actor.direction === v.direction ||
    (actor.direction === "return" &&
      v.direction === "inbound" &&
      v.lines.some((line) => line.type === "RD")));
export const canApprove = (actor: Actor, v: Pick<Visit, "plant" | "direction" | "lines">) =>
  actor.isAdmin || (actor.role === "supervisor" && matchScope(actor, v));
export const canOperate = (actor: Actor, v: Pick<Visit, "plant" | "direction" | "lines">) =>
  actor.isAdmin || (actor.role !== "planner" && matchScope(actor, v));
// The weighing screen (capturing weights, re-scaling, print drafts) is not for planners or gate guards.
export const canWeigh = (actor: Actor, v: Pick<Visit, "plant" | "direction" | "lines">) =>
  canOperate(actor, v) && (actor.isAdmin || actor.role !== "guard");
export function nextWaiting(
  state: Operations,
  plant: string,
  date: string,
  direction: Direction,
) {
  return state.visits
    .filter(
      (v) =>
        v.plant === plant &&
        v.date === date &&
        v.direction === direction &&
        v.stage === "waiting",
    )
    .sort(
      (a, b) =>
        (a.arrivedAt ?? "").localeCompare(b.arrivedAt ?? "") ||
        a.ticket! - b.ticket!,
    )[0];
}
export function compareWeight(
  gross: number,
  tare: number,
  expected: number,
  rule: Rule,
  at: string,
  packagingKg = 0,
): Result {
  if (
    ![gross, tare, expected].every((n) => Number.isFinite(n) && n > 0) ||
    gross <= tare
  )
    throw new Error(
      "Loaded weight must exceed empty weight; all weights and expected net weight must be positive.",
    );
  if (
    ![rule.shortage, rule.excess].every((n) => Number.isFinite(n) && n >= 0) ||
    !["kg", "percent"].includes(rule.unit)
  )
    throw new Error("Invalid tolerance rule.");
  const round = (n: number) => Math.round(n * 100) / 100;
  const net = round(gross - tare),
    variance = round(net - packagingKg - expected);
  const shortage =
    rule.unit === "kg" ? rule.shortage : (expected * rule.shortage) / 100;
  const excess =
    rule.unit === "kg" ? rule.excess : (expected * rule.excess) / 100;
  return {
    gross,
    tare,
    net,
    expected,
    variance,
    percent: (variance / expected) * 100,
    within: variance >= -shortage - 0.000001 && variance <= excess + 0.000001,
    min: round(expected - shortage),
    max: round(expected + excess),
    rule: { ...rule },
    measuredAt: at,
    ...(packagingKg > 0 ? { packagingKg } : {}),
  };
}
// Packaging kg for one product line: bags x kg per bag (saved override, else the catalogue value); 0 when unknown.
export function packagingKgFor(
  state: Pick<Operations, "sites" | "materialCatalog">,
  visit: Pick<Visit, "plant" | "printDefaults" | "productTickets">,
  line: { material: string },
  index: number,
) {
  if (!state.sites.find((site) => site.id === visit.plant)?.netOfPackaging) return 0;
  // Assorted loads (a single product ticket) may state the total packaging weight directly; it replaces bags x kg per bag.
  const total = Number(visit.printDefaults?.totalPackagingKg);
  if (visit.productTickets.length === 1 && total > 0) return Math.round(total * 100) / 100;
  const catalogKg = (state.materialCatalog ?? []).find((m) => m.code.toUpperCase() === line.material.toUpperCase())?.packagingWeight ?? 0;
  const override = Number(visit.printDefaults?.packagingWeights?.[index]);
  const perUnit = override > 0 ? override : catalogKg;
  const qty = Number(visit.printDefaults?.quantities?.[index]) || 0;
  return perUnit > 0 && qty > 0 ? Math.round(qty * perUnit) : 0;
}
export function compareGrossWeight(actual: number, expected: number, at: string): GrossWeightCheck {
  const round = (n: number) => Math.round(n * 100) / 100;
  const variance = round(actual - expected);
  return { actual, expected, variance, percent: (variance / expected) * 100, measuredAt: at };
}
export function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export function createProductTickets(lines: VisitLine[]): ProductTicket[] {
  return lines.map((line, index) => ({
    id: "PRODUCT-" + String(index + 1).padStart(2, "0"),
    sequence: index + 1,
    line: { ...line },
    expectedKg: expectedWeightForLine(line),
    result: null,
  }));
}
function aggregateTicketResults(visit: Visit, at: string): Result {
  const results = visit.productTickets.map((item) => item.result);
  if (!results.length || results.some((item) => !item))
    throw new Error("Every product weighing ticket must be completed first.");
  const complete = results as Result[];
  const round = (n: number) => Math.round(n * 100) / 100;
  const expected = round(complete.reduce((sum, item) => sum + item.expected, 0));
  const net = round(complete.reduce((sum, item) => sum + item.net, 0));
  const packagingKg = round(complete.reduce((sum, item) => sum + (item.packagingKg ?? 0), 0));
  const variance = round(net - packagingKg - expected);
  const versions = complete.map((item) => item.rule.version);
  return {
    gross:
      visit.direction === "inbound"
        ? visit.readings[0].kg
        : visit.readings.at(-1)!.kg,
    tare:
      visit.direction === "inbound"
        ? visit.readings.at(-1)!.kg
        : visit.readings[0].kg,
    net,
    expected,
    variance,
    percent: (variance / expected) * 100,
    within: complete.every((item) => item.within),
    min: round(complete.reduce((sum, item) => sum + item.min, 0)),
    max: round(complete.reduce((sum, item) => sum + item.max, 0)),
    rule: {
      unit: "kg",
      shortage: round(
        complete.reduce((sum, item) => sum + item.expected - item.min, 0),
      ),
      excess: round(
        complete.reduce((sum, item) => sum + item.max - item.expected, 0),
      ),
      version: Math.max(...versions),
      appliedLevel: complete.length > 1 ? "mixed" : complete[0].rule.appliedLevel,
      appliedLabel:
        complete.length > 1
          ? "Per-product hierarchy"
          : complete[0].rule.appliedLabel,
    },
    measuredAt: at,
    ...(packagingKg > 0 ? { packagingKg } : {}),
  };
}
export function createOperations(date: string, owner: string): Operations {
  const now = new Date().toISOString();
  const visits: Visit[] = [];
  const rules: Record<string, Rule> = {};
  for (const company of COMPANIES)
    for (const direction of ["inbound", "outbound"])
      rules[
        toleranceRuleKey({
          level: "company",
          company: company.id,
          direction: direction as Direction,
        })
      ] = {
        unit: "percent",
        shortage: 1,
        excess: 1,
        version: 1,
      };
  const processes: Record<string, ProcessTemplate> = {};
  for (const company of COMPANIES)
    for (const direction of ["inbound", "outbound"] as Direction[])
      processes[processKey(company.id, direction)] = standardProcess(
        company.id,
        direction,
      );
  return {
    schemaVersion: 4,
    revision: 0,
    createdAt: now,
    sampleDate: date,
    visits,
    rules,
    processes,
    companyCodes: COMPANIES.map((c) => ({ ...c })),
    sites: PLANTS.map((p) => ({ id: p.id, company: p.company, label: p.label })),
    materialCatalog: [],
    supervisors: [
      {
        email: owner,
        name: "System Administrator",
        plant: "ALL",
        direction: "both",
      },
    ],
    emailEnabled: false,
    notifications: [],
    audit: [],
  };
}
export function normalizeOperations(input: Operations): Operations {
  const state = structuredClone(input);
  const previousSchemaVersion = state.schemaVersion ?? 0;
  state.schemaVersion = 7;
  state.processes ??= {};
  state.rules ??= {};
  (state.companyCodes as typeof state.companyCodes | undefined) ??= COMPANIES.map((c) => ({ ...c }));
  (state.sites as typeof state.sites | undefined) ??= PLANTS.map((p) => ({ id: p.id, company: p.company, label: p.label }));
  const catalog = new Map((state.materialCatalog ?? []).map((item) => [item.code.trim().toUpperCase(), item]));
  for (const line of state.visits.flatMap((visit) => visit.lines)) {
    const code = line.material.trim().toUpperCase();
    if (code && line.description.trim() && !catalog.has(code))
      catalog.set(code, { code, description: line.description.trim() });
  }
  state.materialCatalog = [...catalog.values()];
  for (const company of COMPANIES) {
    for (const direction of ["inbound", "outbound"] as Direction[]) {
      const companyKey = toleranceRuleKey({
        level: "company",
        company: company.id,
        direction,
      });
      state.rules[companyKey] ??= {
        unit: "percent",
        shortage: 1,
        excess: 1,
        version: 1,
      };
      const pKey = processKey(company.id, direction);
      state.processes[pKey] ??= standardProcess(company.id, direction);
    }
  }
  for (const plant of PLANTS) {
    for (const direction of ["inbound", "outbound"] as Direction[]) {
      const oldKey = plant.id + ":" + direction;
      if (state.rules[oldKey]) {
        const newKey = toleranceRuleKey({
          level: "plant",
          company: plant.company,
          plant: plant.id,
          direction,
        });
        state.rules[newKey] ??= state.rules[oldKey];
      }
    }
  }
  for (const visit of state.visits) {
    visit.company ||= companyForPlant(visit.plant);
    visit.productTickets ??= createProductTickets(visit.lines);
    visit.activeTicket ??= Math.min(
      Math.max(0, visit.readings.length - 1),
      Math.max(0, visit.productTickets.length - 1),
    );
    if (
      visit.result &&
      visit.productTickets.length === 1 &&
      !visit.productTickets[0].result
    )
      visit.productTickets[0].result = visit.result;
  }
  if (previousSchemaVersion < 7) {
    const imported = new Map<string, Visit[]>();
    for (const visit of state.visits) {
      if (
        visit.direction !== "inbound" ||
        !["scheduled", "waiting"].includes(visit.stage) ||
        visit.readings.length > 0 ||
        visit.result
      ) continue;
      const key = JSON.stringify([
        visit.date,
        visit.plant,
        visit.direction,
        visit.lines.some((line) => line.type === "RD") ? "return" : "standard",
        visit.time,
        visit.plate.trim().toUpperCase(),
      ]);
      imported.set(key, [...(imported.get(key) ?? []), visit]);
    }
    const removeIds = new Set<string>();
    for (const group of imported.values()) {
      if (group.length < 2 || !group.some((visit) => visit.id.startsWith("IMP-"))) continue;
      const ordered = [...group].sort((a, b) =>
        (a.stage === "waiting" ? 0 : 1) - (b.stage === "waiting" ? 0 : 1) ||
        (a.arrivedAt ?? "").localeCompare(b.arrivedAt ?? ""),
      );
      const primary = ordered[0];
      for (const extra of ordered.slice(1)) {
        const firstSequence = primary.productTickets.length;
        primary.lines.push(...extra.lines);
        primary.productTickets.push(
          ...extra.productTickets.map((item, index) => ({
            ...item,
            sequence: firstSequence + index + 1,
          })),
        );
        primary.expectedKg = (primary.expectedKg ?? 0) + (extra.expectedKg ?? 0);
        primary.events.push(...extra.events);
        removeIds.add(extra.id);
      }
      primary.events.push({
        at: new Date().toISOString(),
        text: "Combined duplicate imported rows into one truck visit",
        by: "System",
      });
    }
    if (removeIds.size)
      state.visits = state.visits.filter((visit) => !removeIds.has(visit.id));
  }
  return state;
}
export function notificationFor(
  state: Operations,
  visit: Visit,
  now: string,
  emailConfigured: boolean,
): Notification {
  const to = [
    ...new Set(
      state.supervisors
        .filter((s) => matchSupervisor(s, visit))
        .map((s) => s.email),
    ),
  ].slice(0, 3);
  const r = visit.result!;
  const ticketDetails = visit.productTickets.map((item) => {
    const result = item.result!;
    return (
      "Ticket " +
      item.sequence +
      " · " +
      item.line.material +
      " " +
      item.line.description +
      ": expected " +
      kg(result.expected) +
      " kg, measured " +
      kg(result.net) +
      " kg, variance " +
      kg(result.variance) +
      " kg · " +
      (result.within ? "within tolerance" : "EXCEPTION") +
      " · " +
      (result.rule.appliedLevel ?? "company") +
      " rule v" +
      result.rule.version
    );
  });
  return {
    id: crypto.randomUUID(),
    visitId: visit.id,
    to,
    subject:
      "SMF weight variance approval · " +
      visit.plate +
      " · " +
      visit.lines[0].document,
    body: [
      "A " + visit.direction + " delivery requires your decision.",
      "Site: " + (state.sites.find((s) => s.id === visit.plant)?.label ?? visit.plant),
      "Truck: " + visit.plate + " / " + ticket(visit),
      "Reference: " +
        visit.lines.map((l) => l.type + " " + l.document).join(", "),
      "Expected net: " + kg(r.expected) + " kg",
      "Measured net: " + kg(r.net) + " kg",
      "Variance: " + kg(r.variance) + " kg (" + r.percent.toFixed(2) + "%)",
      "Allowed net range: " + kg(r.min) + " to " + kg(r.max) + " kg",
      "Product weighing tickets:",
      ...ticketDetails,
      "Review the delivery and submit your decision using the secure links in this email.",
      "Approval links expire after 48 hours and can only be used once.",
    ].join("\n"),
    status: !to.length
      ? "no_recipients"
      : !emailConfigured || !state.emailEnabled
        ? "not_configured"
        : "pending",
    createdAt: now,
    detail: !to.length
      ? "No supervisor is configured for this site and direction."
      : !emailConfigured || !state.emailEnabled
        ? "Preview only. Configure SMTP and enable email sending in Settings to actually notify recipients."
        : "Ready to notify authorized supervisors.",
  };
}
export type Command = {
  kind: string;
  id?: string;
  plate?: string;
  driver?: string;
  carrier?: string;
  reason?: string;
  reading?: Reading;
  rule?: Rule;
  level?: ToleranceLevel;
  company?: string;
  material?: string;
  materialCode?: string;
  materialDescription?: string;
  materialType?: MaterialType;
  process?: ProcessTemplate;
  plant?: string;
  direction?: Direction;
  emailEnabled?: boolean;
  email?: string;
  name?: string;
  recipientPlant?: string;
  recipientDirection?: Direction | "both";
  companyId?: string;
  companyName?: string;
  siteId?: string;
  siteLabel?: string;
  siteCompany?: string;
  packagingWeight?: number;
  drNo?: string;
  invoice?: string;
  quantities?: string[];
  packagingWeights?: string[];
  totalPackagingKg?: string;
};
export function operationalDatePHT(iso: string): string {
  // Operational day rolls at 06:00 PHT — arrivals before 06:00 belong to the previous calendar day
  const phtHour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", hour: "numeric", hour12: false }).format(new Date(iso))
  );
  const phtDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  if (phtHour < 6) {
    const d = new Date(phtDate + "T00:00:00.000Z");
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  return phtDate;
}

export function applyCommand(
  state: Operations,
  cmd: Command,
  actor: Actor,
  now: string,
  emailConfigured = false,
): Operations {
  const s: Operations = structuredClone(state);
  if (cmd.kind === "settings") {
    if (!actor.isAdmin)
      throw new Error("Only the prototype administrator can change settings.");
    const level: ToleranceLevel =
      cmd.level ?? (cmd.material ? "material" : cmd.plant ? "plant" : "company");
    const company = cmd.company ?? companyForPlant(cmd.plant ?? "");
    if (
      !s.companyCodes.some((item) => item.id === company) ||
      !["company", "plant", "material"].includes(level) ||
      (level !== "company" &&
        !s.sites.some(
          (item) => item.id === cmd.plant && item.company === company,
        )) ||
      (level === "material" &&
        (!cmd.material?.trim() || cmd.material.trim().length > 80)) ||
      !["inbound", "outbound"].includes(cmd.direction ?? "") ||
      (cmd.materialType !== undefined && !["FG", "RM"].includes(cmd.materialType)) ||
      !cmd.rule
    )
      throw new Error(
        "Select a valid company, tolerance level, plant, material and direction.",
      );
    const r = cmd.rule;
    if (
      !Number.isFinite(r.shortage) ||
      !Number.isFinite(r.excess) ||
      r.shortage < 0 ||
      r.excess < 0 ||
      (r.unit === "percent" && (r.shortage > 100 || r.excess > 100)) ||
      !["percent", "kg"].includes(r.unit)
    )
      throw new Error(
        "Enter valid, non-negative tolerance limits (percent limits cannot exceed 100).",
      );
    const key = toleranceRuleKey({
      level,
      company,
      plant: cmd.plant,
      material: cmd.material?.trim(),
      ...(cmd.materialType ? { materialType: cmd.materialType } : {}),
      direction: cmd.direction!,
    });
    s.rules[key] = { ...r, version: (s.rules[key]?.version ?? 0) + 1 };
    if (cmd.process) {
      const expectedIds: ProcessStepId[] = [
        "queue",
        "initial_weigh",
        "product_handling",
        "product_weighing",
        "weight_check",
        "approval",
        "gate_exit",
      ];
      const ids = cmd.process.steps.map((step) => step.id);
      if (
        cmd.process.company !== company ||
        cmd.process.direction !== cmd.direction ||
        cmd.process.steps.length !== expectedIds.length ||
        new Set(ids).size !== expectedIds.length ||
        expectedIds.some((id) => !ids.includes(id)) ||
        cmd.process.steps.some(
          (step) =>
            !step.label.trim() ||
            step.label.trim().length > 80 ||
            (step.required && !step.enabled),
        )
      )
        throw new Error(
          "Check the company process labels, enabled steps and sequence.",
        );
      const pKey = processKey(company, cmd.direction!);
      s.processes[pKey] = {
        company,
        direction: cmd.direction!,
        version: (s.processes[pKey]?.version ?? 0) + 1,
        steps: cmd.process.steps.map((step) => ({
          ...step,
          label: step.label.trim(),
        })),
      };
    }
    if (cmd.emailEnabled && !emailConfigured)
      throw new Error(
        "Configure the email gateway before enabling email sending.",
      );
    s.emailEnabled = !!cmd.emailEnabled;
    s.audit.push({
      at: now,
      by: actor.email,
      text:
        "Updated " + level + (cmd.materialType ? " " + cmd.materialType : "") + " tolerance " + key + " to version " +
        s.rules[key].version +
        (cmd.process
          ? " and " + company + " " + cmd.direction + " process template to version " +
            s.processes[processKey(company, cmd.direction!)].version
          : "") +
        ". Existing comparisons retain their original rules.",
    });
    return s;
  }
  if (cmd.kind === "add_recipient" || cmd.kind === "remove_recipient") {
    if (!actor.isAdmin)
      throw new Error("Only the administrator can manage notification recipients.");
    const email = (cmd.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    if (cmd.kind === "remove_recipient") {
      if (!s.supervisors.some((x) => x.email === email))
        throw new Error("Recipient was not found.");
      s.supervisors = s.supervisors.filter((x) => x.email !== email);
      s.audit.push({
        at: now,
        by: actor.email,
        text: "Removed notification recipient " + email,
      });
      return s;
    }
    if (
      !cmd.name?.trim() ||
      !["ALL", ...s.sites.map((p) => p.id)].includes(cmd.recipientPlant ?? "") ||
      !["inbound", "outbound", "both"].includes(cmd.recipientDirection ?? "")
    )
      throw new Error("Enter a name, and select a valid site and direction.");
    if (s.supervisors.some((x) => x.email === email))
      throw new Error("A recipient with this email already exists.");
    const siteCount = s.supervisors.filter((x) => x.plant === cmd.recipientPlant).length;
    if (siteCount >= MAX_RECIPIENTS_PER_SITE)
      throw new Error(`A maximum of ${MAX_RECIPIENTS_PER_SITE} notification recipients per site is allowed.`);
    s.supervisors.push({
      email,
      name: cmd.name.trim(),
      plant: cmd.recipientPlant!,
      direction: cmd.recipientDirection!,
    });
    s.audit.push({
      at: now,
      by: actor.email,
      text: "Added notification recipient " + email,
    });
    return s;
  }
  if (cmd.kind === "add_material") {
    if (!actor.isAdmin) throw new Error("Only the administrator can manage the material catalog.");
    const code = (cmd.materialCode ?? "").trim().toUpperCase();
    const description = (cmd.materialDescription ?? "").trim();
    if (!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(code))
      throw new Error("Enter a material code using up to 40 letters, digits, dots, slashes, dashes, or underscores.");
    if (!description || description.length > 150)
      throw new Error("Enter a material description (max 150 characters).");
    if (s.materialCatalog.some((item) => item.code.toUpperCase() === code))
      throw new Error("A material with this code already exists.");
    if (s.materialCatalog.length >= 1000)
      throw new Error("The material catalog is full.");
    s.materialCatalog.push({ code, description });
    s.materialCatalog.sort((a, b) => a.code.localeCompare(b.code));
    s.audit.push({ at: now, by: actor.email, text: "Added material " + code + " - " + description });
    return s;
  }
  if (cmd.kind === "add_company") {
    if (!actor.isAdmin)
      throw new Error("Only the administrator can manage company codes.");
    const id = (cmd.companyId ?? "").trim().toUpperCase();
    const name = (cmd.companyName ?? "").trim();
    if (!/^[A-Z0-9]{1,10}$/.test(id))
      throw new Error("Enter a valid company code (1–10 letters or digits).");
    if (!name || name.length > 100)
      throw new Error("Enter a company name (max 100 characters).");
    if (s.companyCodes.some((c) => c.id === id))
      throw new Error("A company code with this ID already exists.");
    if (s.companyCodes.length >= 20)
      throw new Error("The company code list is full.");
    s.companyCodes.push({ id, name });
    s.audit.push({ at: now, by: actor.email, text: "Added company code " + id + " · " + name });
    return s;
  }
  if (cmd.kind === "remove_company") {
    if (!actor.isAdmin)
      throw new Error("Only the administrator can manage company codes.");
    const id = (cmd.companyId ?? "").trim();
    if (!s.companyCodes.some((c) => c.id === id))
      throw new Error("Company code was not found.");
    if (s.visits.some((v) => v.company === id))
      throw new Error("Cannot remove a company code that has active deliveries.");
    s.companyCodes = s.companyCodes.filter((c) => c.id !== id);
    s.audit.push({ at: now, by: actor.email, text: "Removed company code " + id });
    return s;
  }
  if (cmd.kind === "add_site") {
    if (!actor.isAdmin) throw new Error("Only the administrator can manage sites.");
    const id = (cmd.siteId ?? "").trim().toUpperCase();
    const label = (cmd.siteLabel ?? "").trim();
    const company = (cmd.siteCompany ?? "").trim();
    if (!/^[A-Z0-9]{1,10}$/.test(id)) throw new Error("Enter a valid site code (1–10 letters or digits).");
    if (!label || label.length > 100) throw new Error("Enter a site label (max 100 characters).");
    if (!s.companyCodes.some((c) => c.id === company)) throw new Error("Select a valid company code.");
    if (s.sites.some((p) => p.id === id)) throw new Error("A site with this code already exists.");
    if (s.sites.length >= 50) throw new Error("The site list is full.");
    s.sites.push({ id, company, label });
    s.audit.push({ at: now, by: actor.email, text: "Added site " + id + " · " + label });
    return s;
  }
  if (cmd.kind === "remove_site") {
    if (!actor.isAdmin) throw new Error("Only the administrator can manage sites.");
    const id = (cmd.siteId ?? "").trim();
    if (!s.sites.some((p) => p.id === id)) throw new Error("Site was not found.");
    if (s.visits.some((v) => v.plant === id)) throw new Error("Cannot remove a site that has active deliveries.");
    s.sites = s.sites.filter((p) => p.id !== id);
    s.audit.push({ at: now, by: actor.email, text: "Removed site " + id });
    return s;
  }
  if (cmd.kind === "toggle_site_packaging") {
    if (!actor.isAdmin) throw new Error("Only the administrator can manage sites.");
    const id = (cmd.siteId ?? "").trim();
    const site = s.sites.find((p) => p.id === id);
    if (!site) throw new Error("Site was not found.");
    site.netOfPackaging = !site.netOfPackaging;
    s.audit.push({ at: now, by: actor.email, text: `Net-of-packaging ${site.netOfPackaging ? "enabled" : "disabled"} for site ${id}` });
    return s;
  }
  if (cmd.kind === "update_material") {
    if (!actor.isAdmin) throw new Error("Only the administrator can manage the material catalog.");
    const code = (cmd.materialCode ?? "").trim().toUpperCase();
    const item = s.materialCatalog.find((m) => m.code.toUpperCase() === code);
    if (!item) throw new Error("Material was not found in the catalog.");
    const weight = cmd.packagingWeight ?? 0;
    if (weight < 0 || weight > 200000) throw new Error("Packaging weight must be between 0 and 200,000 kg.");
    item.packagingWeight = weight > 0 ? weight : undefined;
    s.audit.push({ at: now, by: actor.email, text: `Updated packaging weight for ${code}: ${weight > 0 ? weight + " kg" : "cleared"}` });
    return s;
  }
  if (cmd.kind === "save_print_draft") {
    const v = s.visits.find((v) => v.id === cmd.id);
    if (!v) throw new Error("Delivery was not found.");
    if (!canWeigh(actor, v)) throw new Error("You are not authorized to use the weighing screen.");
    v.printDefaults = {
      drNo: (cmd.drNo ?? "").trim(),
      invoice: (cmd.invoice ?? "").trim(),
      quantities: cmd.quantities ?? [],
      packagingWeights: cmd.packagingWeights ?? [],
      ...((cmd.totalPackagingKg ?? "").trim() ? { totalPackagingKg: (cmd.totalPackagingKg ?? "").trim() } : {}),
    };
    return s;
  }
  const v = s.visits.find((v) => v.id === cmd.id);
  if (!v) throw new Error("Delivery was not found.");
  if (!canOperate(actor, v))
    throw new Error(
      "You are not authorized for this site and delivery direction.",
    );
  if ((cmd.kind === "capture" || cmd.kind === "rescale") && !canWeigh(actor, v))
    throw new Error("You are not authorized to use the weighing screen.");
  let text = "";
  const allowed = (...stages: Stage[]) => {
    if (!stages.includes(v.stage))
      throw new Error(
        "This action is not available at the current process step. Refresh and try again.",
      );
  };
  switch (cmd.kind) {
    case "checkin": {
      allowed("scheduled");
      const plate = (cmd.plate ?? "").trim().toUpperCase(),
        driver = (cmd.driver ?? "").trim();
      const plateKey = (p: string) => p.replace(/[^A-Z0-9]/g, "");
      if (plateKey(plate).length < 4 || !driver)
        throw new Error("Enter a valid truck plate and driver name.");
      if (
        s.visits.some(
          (x) =>
            x.id !== v.id &&
            x.plant === v.plant &&
            !["scheduled", "cleared", "completed", "rejected", "cancelled"].includes(x.stage) &&
            plateKey(x.plate) === plateKey(plate),
        )
      )
        throw new Error("This truck plate is already active at this site.");
      v.plate = plate;
      v.driver = driver;
      v.carrier = (cmd.carrier ?? "").trim();
      const opDay = operationalDatePHT(now);
      v.ticket =
        1 +
        Math.max(
          0,
          ...s.visits
            .filter(
              (x) =>
                x.plant === v.plant &&
                x.direction === v.direction &&
                x.arrivedAt != null &&
                operationalDatePHT(x.arrivedAt) === opDay,
            )
            .map((x) => x.ticket ?? 0),
        );
      v.arrivedAt = now;
      v.stage = "waiting";
      text = "Arrival recorded · " + ticket(v);
      break;
    }
    case "cancel_delivery":
      allowed("scheduled");
      if (!cmd.reason?.trim()) throw new Error("Enter the reason for rejecting this delivery.");
      v.stage = "cancelled";
      v.cancelReason = cmd.reason.trim();
      text = "Delivery rejected before check-in: " + v.cancelReason;
      break;
    case "reinstate":
      allowed("cancelled");
      v.stage = "scheduled";
      v.cancelReason = undefined;
      text = "Rejected delivery reinstated · ready to check in";
      break;
    case "call":
      allowed("waiting");
      if (s.visits.some((x) => x.plant === v.plant && x.stage === "called"))
        throw new Error(
          "Send the currently called truck to the scale, or place it on hold first.",
        );
      if (nextWaiting(s, v.plant, v.date, v.direction)?.id !== v.id)
        throw new Error("Call the first truck in the arrival queue.");
      v.stage = "called";
      text = "Called to the weighbridge";
      break;
    case "send":
      allowed("called");
      v.stage = "first_weigh";
      text = "Sent to the weighbridge for first weighing";
      break;
    case "hold":
      allowed("waiting", "called");
      if (!cmd.reason?.trim()) throw new Error("Enter a hold reason.");
      v.heldFrom = "waiting";
      v.stage = "held";
      v.holdReason = cmd.reason.trim();
      text = "Placed on hold: " + v.holdReason;
      break;
    case "resume":
      allowed("held");
      v.stage = v.heldFrom ?? "waiting";
      v.holdReason = "";
      text = "Returned to queue with original arrival priority";
      break;
    case "handling_done":
      allowed("handling");
      v.stage = "second_weigh";
      const handlingTicket = v.productTickets[v.activeTicket];
      text =
        (v.direction === "inbound" ? "Unloading" : "Loading") +
        " complete for " +
        handlingTicket.line.description +
        " · return to weighbridge for ticket " +
        handlingTicket.sequence;
      break;
    case "capture": {
      allowed("first_weigh", "second_weigh");
      const isDdInbound = v.direction === "inbound" && v.lines.some((l) => l.type === "DD");
      if (
        (v.direction !== "outbound" && !isDdInbound && (!v.expectedKg || !Number.isFinite(v.expectedKg) || v.expectedKg <= 0)) ||
        !v.productTickets.length
      )
        throw new Error(
          "A valid expected net cargo weight is required before weighing.",
        );
      const r = cmd.reading;
      if (
        !r ||
        !Number.isFinite(r.kg) ||
        r.kg <= 0 ||
        r.kg > 200000 ||
        !["manual", "scale"].includes(r.source)
      )
        throw new Error(
          "Enter a weight greater than zero and no more than 200,000 kg.",
        );
      if (r.source === "manual" && !r.reason.trim())
        throw new Error("Record why the weight is being entered manually.");
      if (v.stage === "first_weigh") {
        if (v.readings.length)
          throw new Error("First weight is already recorded.");
        v.readings.push({
          ...r,
          label:
            "Initial " +
            (v.direction === "inbound" ? "loaded" : "empty") +
            " truck weight",
        });
        if (v.direction === "inbound" && v.expectedGrossKg && v.expectedGrossKg > 0)
          v.grossWeightCheck = compareGrossWeight(r.kg, v.expectedGrossKg, now);
        v.stage = "handling";
        text =
          (v.direction === "inbound" ? "Loaded" : "Empty") +
          " truck weighed: " +
          kg(r.kg) +
          " kg · begin product ticket 1 of " +
          v.productTickets.length;
      } else {
        if (!v.readings.length)
          throw new Error(
            "The initial truck weighing must be recorded before product tickets.",
          );
        const product = v.productTickets[v.activeTicket];
        if (!product || product.result)
          throw new Error("Select an incomplete product weighing ticket.");
        // Bags typed on the weighing screen travel with the capture so the tolerance uses them even if not saved separately.
        if (cmd.quantities || cmd.packagingWeights || cmd.totalPackagingKg !== undefined)
          v.printDefaults = {
            drNo: v.printDefaults?.drNo ?? "",
            invoice: v.printDefaults?.invoice ?? "",
            quantities: cmd.quantities ?? v.printDefaults?.quantities ?? [],
            packagingWeights: cmd.packagingWeights ?? v.printDefaults?.packagingWeights ?? [],
            ...((cmd.totalPackagingKg ?? v.printDefaults?.totalPackagingKg ?? "").trim()
              ? { totalPackagingKg: (cmd.totalPackagingKg ?? v.printDefaults?.totalPackagingKg ?? "").trim() }
              : {}),
          };
        const previous = v.readings.at(-1)!;
        const gross = v.direction === "inbound" ? previous.kg : r.kg,
          tare = v.direction === "inbound" ? r.kg : previous.kg;
        const net = Math.round((gross - tare) * 100) / 100;
        // DD inbound: net weight becomes the expected weight (variance = 0, always within)
        const effectiveExpected = product.line.type === "DD" && v.direction === "inbound" ? net : product.expectedKg;
        product.result = compareWeight(
          gross,
          tare,
          effectiveExpected,
          resolveTolerance(s, v, product.line.material, product.line.materialType),
          now,
          (product.line.type === "DD" && v.direction === "inbound") ? 0 : packagingKgFor(s, v, product.line, v.activeTicket),
        );
        v.readings.push({
          ...r,
          ticketId: product.id,
          label:
            "Product " + product.sequence + " · " + product.line.description,
        });
        text =
          "Product ticket " +
          product.sequence +
          " of " +
          v.productTickets.length +
          " · " +
          product.line.description +
          " · net " +
          kg(product.result.net) +
          " kg · " +
          (product.result.within ? "within tolerance" : "outside tolerance");
        if (v.activeTicket < v.productTickets.length - 1) {
          v.activeTicket += 1;
          v.stage = "handling";
          text +=
            " · continue with product " +
            (v.activeTicket + 1) +
            ": " +
            v.productTickets[v.activeTicket].line.description;
        } else {
          // For outbound, gross is the loaded-truck weight on the last product ticket
          if (v.direction === "outbound" && v.expectedGrossKg && v.expectedGrossKg > 0)
            v.grossWeightCheck = compareGrossWeight(gross, v.expectedGrossKg, now);
          v.result = aggregateTicketResults(v, now);
          v.stage = v.result.within ? "cleared" : "approval";
          text += v.result.within
            ? " · all product tickets cleared"
            : " · supervisor approval required";
          if (!v.result.within)
            s.notifications.push(notificationFor(s, v, now, emailConfigured));
        }
      }
      break;
    }
    case "approve":
    case "reject":
      allowed("approval");
      if (!canApprove(actor, v))
        throw new Error(
          "Only an authorized supervisor can decide this exception.",
        );
      if (!v.result || v.result.within)
        throw new Error("No weight exception is awaiting approval.");
      if (!cmd.reason?.trim())
        throw new Error("A decision reason is required.");
      v.decision = {
        outcome: cmd.kind === "approve" ? "approved" : "rejected",
        reason: cmd.reason.trim(),
        by: actor.email,
        at: now,
      };
      v.stage = cmd.kind === "approve" ? "cleared" : "rejected";
      text = "Delivery " + v.decision.outcome + ": " + v.decision.reason;
      break;
    case "rescale":
      allowed("rejected");
      if (!canOperate(actor, v))
        throw new Error("You are not authorized to send this delivery back for re-scaling.");
      // Keep the initial truck weight; only the product weighing(s) are repeated.
      v.readings = v.readings.filter((r) => !r.ticketId).slice(0, 1);
      v.result = null;
      v.decision = null;
      v.activeTicket = 0;
      v.productTickets = v.productTickets.map((pt) => ({ ...pt, result: null }));
      if (v.direction === "outbound") v.grossWeightCheck = undefined;
      v.stage = v.readings.length ? "second_weigh" : "first_weigh";
      text = v.readings.length
        ? "Sent back to weighbridge for re-scaling · initial truck weight kept, repeat the product weighing"
        : "Sent back to weighbridge for re-scaling";
      break;
    case "complete":
      allowed("cleared");
      v.stage = "completed";
      text = "Gate exit recorded · delivery process completed";
      break;
    case "renew_qr":
      v.token = newToken();
      v.tokenExpires = new Date(
        new Date(now).getTime() + 7 * 86400000,
      ).toISOString();
      text = "Trucker QR pass renewed; previous pass invalidated";
      break;
    default:
      throw new Error("Unknown operation.");
  }
  v.events.push({ at: now, text, by: actor.email });
  return s;
}
export function driverView(
  state: Operations,
  tokenValue: string,
  now = Date.now(),
) {
  const v = state.visits.find(
    (x) => x.token === tokenValue && new Date(x.tokenExpires).getTime() > now,
  );
  if (!v) return null;
  const ahead =
    v.stage === "waiting"
      ? state.visits.filter(
          (x) =>
            x.plant === v.plant &&
            x.direction === v.direction &&
            x.date === v.date &&
            x.stage === "waiting" &&
            (x.arrivedAt! < v.arrivedAt! ||
              (x.arrivedAt === v.arrivedAt && x.ticket! < v.ticket!)),
        ).length
      : null;
  const messages: Record<Stage, string> = {
    scheduled:
      "Proceed to the gate at your scheduled arrival time for check-in.",
    waiting:
      "Please wait in the designated parking area. Your queue position updates automatically.",
    called:
      "Your truck has been called. Proceed to the weighbridge when instructed.",
    held: "Your truck is on hold. Please contact the gate operator.",
    first_weigh:
      "Proceed with the first weighing and follow the scale operator’s instructions.",
    handling:
      v.direction === "inbound"
        ? "Unload the next product, then return to the weighbridge for its ticket weight."
        : "Load the next product, then return to the weighbridge for its ticket weight.",
    second_weigh:
      "Return to the weighbridge to complete product ticket " +
      (v.activeTicket + 1) +
      " of " +
      v.productTickets.length +
      ".",
    approval:
      "A weight check needs supervisor review. Please wait for further instructions.",
    cleared:
      "Your delivery has been cleared. Proceed to the gate for exit processing.",
    rejected:
      "The delivery has been rejected. Contact the gate operator for instructions.",
    cancelled:
      "This delivery was rejected before check-in. Contact the gate operator for instructions.",
    completed:
      "Gate exit has been recorded. Your delivery process is complete.",
  };
  const process = processFor(state, v);
  return {
    id: v.id,
    plate: v.plate || "Not assigned",
    direction: v.direction,
    site: state.sites.find((p) => p.id === v.plant)?.label,
    date: v.date,
    scheduledTime: v.time,
    stage: v.stage,
    ticket: ticket(v),
    ahead,
    message: messages[v.stage],
    processSteps: process.steps
      .filter((step) => step.enabled)
      .map((step) => ({ id: step.id, label: step.label })),
    currentProcessStep: currentProcessStep(v),
    ticketProgress: {
      completed: v.productTickets.filter((item) => item.result).length,
      total: v.productTickets.length,
      current: Math.min(v.activeTicket + 1, v.productTickets.length),
    },
    expires: v.tokenExpires,
    updatedAt: v.events.at(-1)?.at ?? state.createdAt,
    milestones: v.events.map((e) => ({
      at: e.at,
      label: e.text.startsWith("Delivery approved")
        ? "Supervisor approved delivery"
        : e.text.startsWith("Delivery rejected")
          ? "Supervisor rejected delivery"
          : e.text.startsWith("Placed on hold")
            ? "Truck placed on hold"
            : e.text.includes("net weight")
              ? "Weight verification completed"
              : e.text.includes("weighed:")
                ? "Truck weight recorded"
                : e.text.includes("QR pass")
                  ? "Tracking pass updated"
                  : e.text,
    })),
  };
}



