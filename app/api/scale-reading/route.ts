import { z } from "zod";
import { checkApiKey, getAllScaleReadings, isStale, saveScaleReading } from "@/lib/scale-bridge";
import { apiError, identity, requireViewer, loadState } from "@/lib/operations-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET — returns all device readings; requires a logged-in operator session
export async function GET(request: Request) {
  try {
    const actor = await identity(request);
    const state = await loadState();
    requireViewer(state, actor);
    const readings = await getAllScaleReadings();
    // ?plant= lets the UI narrow readings to the visit's plant (useful for admins)
    const queryPlant = new URL(request.url).searchParams.get("plant")?.toUpperCase() ?? "";
    const plantFilter = queryPlant || (actor.isAdmin ? "" : actor.plant.toUpperCase());
    const filtered = plantFilter
      ? readings.filter((r) => r.plant && r.plant.toUpperCase() === plantFilter)
      : readings;
    return Response.json({
      readings: filtered.map((r) => ({ ...r, stale: isStale(r) })),
    });
  } catch (e) {
    return apiError(e);
  }
}

const schema = z.object({
  weightKg: z.number().positive().max(200000),
  unit: z.enum(["kg", "t"]).default("kg"),
  deviceId: z.string().min(1).max(100),
  plant: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
  transType: z.string().max(50).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  transNumber: z.string().max(100).optional(),
});

function normalizeDirection(transType?: string): "inbound" | "outbound" | undefined {
  const t = (transType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t === "delivery") return "inbound";
  if (t === "withdrawal") return "outbound";
  return undefined;
}

// POST — called by the scale bridge agent to push a new reading
export async function POST(request: Request) {
  try {
    checkApiKey(request);
    const { transType, ...body } = schema.parse(await request.json());
    const direction = normalizeDirection(transType);
    const reading = {
      ...body,
      ...(direction ? { direction } : {}),
      receivedAt: new Date().toISOString(),
    };
    await saveScaleReading(reading);
    return Response.json({ ok: true, receivedAt: reading.receivedAt });
  } catch (e) {
    return apiError(e);
  }
}
