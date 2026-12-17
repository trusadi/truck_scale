import { z } from "zod";
import { identity, checkOrigin, apiError, HttpError } from "@/lib/operations-server";
import type { VisitLine } from "@/lib/operations";
import { createProductTickets, matchScope } from "@/lib/operations";
import {
  deleteVisit,
  getVisit,
  loadConfig,
  opsDb,
  recordChange,
  saveConfig,
  visitsWithDocument,
  writeTransaction,
  writeVisit,
} from "@/lib/operations-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const lineSchema = z.object({
  type: z.enum(["PO", "STO", "RD", "DO", "SH", "RS", "SO", "DD"]),
  document: z.string().trim().max(60).default(""),
  item: z.string().trim().min(1).max(20),
  material: z.string().trim().max(80).default(""),
  description: z.string().trim().max(150).default(""),
  quantity: z.number().positive().max(200000),
  unit: z.literal("KG"),
  materialType: z.enum(["RM", "FG"]).optional(),
  expectedBags: z.number().int().positive().max(1000000).optional(),
  actualBags: z.number().int().nonnegative().max(1000000).optional(),
}).strict();
const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("edit"),
    revision: z.number().int().nonnegative().optional(),
    version: z.number().int().nonnegative().optional(),
    id: z.string().min(1).max(100),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    supplier: z.string().trim().max(150),
    plate: z.string().trim().max(20),
    truckType: z.string().trim().max(50).default(""),
    hauler: z.string().trim().max(150).default(""),
    driver: z.string().trim().max(100),
    driverId: z.string().trim().max(50).default(""),
    helperName: z.string().trim().max(100).default(""),
    helperId: z.string().trim().max(50).default(""),
    contact: z.string().trim().max(30).default(""),
    lines: z.array(lineSchema).min(1).max(100),
  }).strict(),
  z.object({
    kind: z.literal("delete"),
    revision: z.number().int().nonnegative().optional(),
    version: z.number().int().nonnegative().optional(),
    id: z.string().min(1).max(100),
  }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await identity(request);
    const raw = await request.text();
    if (raw.length > 100000) throw new HttpError("The request is too large.", 413);
    const cmd = schema.parse(JSON.parse(raw));
    const db = await opsDb();
    const revision = writeTransaction(db, () => {
      const target = getVisit(db, cmd.id);
      if (!target) throw new HttpError("Delivery was not found.", 404);
      // Any signed-in user may correct deliveries for their own site and direction; only an administrator may remove one.
      if (cmd.kind === "delete" && !actor.isAdmin) throw new HttpError("Only an administrator can remove scheduled deliveries.", 403);
      if (!actor.isAdmin && !matchScope(actor, target)) throw new HttpError("You are not authorized for this site and delivery direction.", 403);
      if (cmd.version != null && cmd.version !== target.version)
        throw new HttpError("This delivery changed. Refresh and try again.", 409);
      if (["completed", "rejected", "cleared"].includes(target.stage) && cmd.kind !== "delete")
        throw new HttpError("This delivery has already been completed or closed.", 409);
      if (cmd.kind === "edit" && target.direction !== "outbound" && cmd.lines.some((l) => !l.document))
        throw new HttpError("Document number is required for inbound deliveries.", 400);
      if (cmd.kind === "edit" && target.direction !== "outbound" && cmd.lines.some((l) => !l.material || !l.description))
        throw new HttpError("Material code and product description are required for inbound deliveries.", 400);
      if (cmd.kind === "delete") {
        deleteVisit(db, cmd.id);
      } else {
        const date = new Date(cmd.date + "T00:00:00.000Z");
        if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== cmd.date)
          throw new HttpError("Enter a valid delivery date.");
        const lineKeys = new Set<string>();
        for (const line of cmd.lines) {
          const key = line.document + "|" + line.item;
          if (line.document && lineKeys.has(key)) throw new HttpError("Each document must have unique item numbers.");
          if (line.document) lineKeys.add(key);
          if (line.document && visitsWithDocument(db, target.plant, line.document, line.item).some((other) => other.id !== target.id && other.date === cmd.date))
            throw new HttpError(`Document ${line.document}, item ${line.item} already exists at this site for ${cmd.date}.`);
        }
        target.date = cmd.date;
        target.time = cmd.time;
        const isOutbound = target.direction === "outbound";
        target.origin = cmd.supplier || (isOutbound ? "Outbound customer" : "Inbound supplier");
        target.carrier = cmd.hauler || cmd.supplier;
        target.plate = cmd.plate.toUpperCase();
        target.truckType = cmd.truckType || undefined;
        target.driver = cmd.driver;
        target.driverId = cmd.driverId || undefined;
        target.helperName = cmd.helperName || undefined;
        target.helperId = cmd.helperId || undefined;
        target.contact = cmd.contact || undefined;
        target.lines = cmd.lines as VisitLine[];
        target.expectedKg = target.lines.reduce((sum, line) => sum + line.quantity, 0);
        target.productTickets = createProductTickets(target.lines);
        target.activeTicket = 0;
        target.events.push({ at: new Date().toISOString(), by: actor.email, text: `Scheduled ${isOutbound ? "outbound" : "inbound"} delivery corrected` });
        writeVisit(db, target, target.version + 1);
        const { config, configRevision } = loadConfig(db);
        const catalog = new Map(config.materialCatalog.map((item) => [item.code.toUpperCase(), item]));
        for (const line of target.lines) {
          const code = line.material.trim().toUpperCase();
          if (code && line.description.trim() && !catalog.has(code))
            catalog.set(code, { code, description: line.description.trim() });
        }
        if (catalog.size !== config.materialCatalog.length)
          saveConfig(db, { ...config, materialCatalog: [...catalog.values()] }, configRevision + 1);
      }
      return recordChange(db);
    });
    return Response.json({ revision, deleted: cmd.kind === "delete" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json({ error: "Check the required fields and product rows." }, { status: 400 });
    return apiError(error);
  }
}
