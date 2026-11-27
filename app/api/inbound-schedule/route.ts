import { z } from "zod";
import { saveState, loadState, identity, checkOrigin, apiError, HttpError } from "@/lib/operations-server";
import type { VisitLine } from "@/lib/operations";
import { createProductTickets } from "@/lib/operations";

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
    revision: z.number().int().nonnegative(),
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
    revision: z.number().int().nonnegative(),
    id: z.string().min(1).max(100),
  }).strict(),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await identity(request);
    if (!actor.isAdmin) throw new HttpError("Only an administrator can correct scheduled deliveries.", 403);
    const raw = await request.text();
    if (raw.length > 100000) throw new HttpError("The request is too large.", 413);
    const cmd = schema.parse(JSON.parse(raw));
    const state = await loadState();
    if (state.revision !== cmd.revision)
      throw new HttpError("The schedule changed. Refresh and try again.", 409);
    const visit = state.visits.find((item) => item.id === cmd.id);
    if (!visit) throw new HttpError("Delivery was not found.", 404);
    if (["completed", "rejected", "cleared"].includes(visit.stage) && cmd.kind !== "delete")
      throw new HttpError("This delivery has already been completed or closed.", 409);
    if (cmd.kind === "edit" && visit.direction !== "outbound" && cmd.lines.some((l) => !l.document))
      throw new HttpError("Document number is required for inbound deliveries.", 400);
    if (cmd.kind === "edit" && visit.direction !== "outbound" && cmd.lines.some((l) => !l.material || !l.description))
      throw new HttpError("Material code and product description are required for inbound deliveries.", 400);
    const next = structuredClone(state);
    const target = next.visits.find((item) => item.id === cmd.id)!;
    if (cmd.kind === "delete") {
      next.visits = next.visits.filter((item) => item.id !== cmd.id);
    } else {
      const date = new Date(cmd.date + "T00:00:00.000Z");
      if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== cmd.date)
        throw new HttpError("Enter a valid delivery date.");
      const lineKeys = new Set<string>();
      for (const line of cmd.lines) {
        const key = line.document + "|" + line.item;
        if (line.document && lineKeys.has(key)) throw new HttpError("Each document must have unique item numbers.");
        if (line.document) lineKeys.add(key);
        if (line.document && next.visits.some((other) => other.id !== target.id && other.plant === target.plant && other.date === cmd.date && other.lines.some((otherLine) => otherLine.document === line.document && otherLine.item === line.item)))
          throw new HttpError(`Document ${line.document}, item ${line.item} already exists at this site for ${cmd.date}.`);
      }
      target.date = cmd.date;
      target.time = cmd.time;
      const isOutbound = visit.direction === "outbound";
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
      target.events.push({ at: new Date().toISOString(), by: actor.email, text: `Scheduled ${isOutbound ? "outbound" : "inbound"} delivery corrected by administrator` });
    }
    await saveState(next, cmd.revision);
    return Response.json({ revision: next.revision, deleted: cmd.kind === "delete" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json({ error: "Check the required fields and product rows." }, { status: 400 });
    return apiError(error);
  }
}
