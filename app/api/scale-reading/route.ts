import { z } from "zod";
import { checkApiKey, getAllScaleReadings, isStale, saveScaleReading } from "@/lib/scale-bridge";
import { apiError, HttpError, identity } from "@/lib/operations-server";
import { opsDb, scaleDevicePlant } from "@/lib/operations-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET — returns the current device readings (stale ones are left out); requires a logged-in operator session
export async function GET(request: Request) {
  try {
    const actor = await identity(request);
    const readings = await getAllScaleReadings();
    // ?plant= lets the UI narrow readings to the visit's plant (useful for admins)
    const queryPlant = new URL(request.url).searchParams.get("plant")?.toUpperCase() ?? "";
    const plantFilter = queryPlant || (actor.isAdmin ? "" : actor.plant.toUpperCase());
    const filtered = plantFilter
      ? readings.filter((r) => r.plant && r.plant.toUpperCase() === plantFilter)
      : readings;
    return Response.json({
      readings: filtered.filter((r) => !isStale(r)),
    });
  } catch (e) {
    return apiError(e);
  }
}

const schema = z.object({
  // The weight in the given unit (the field is called weightKg for compatibility); tonnes are converted below.
  weightKg: z.number().positive().max(200000),
  unit: z.enum(["kg", "t"]).default("kg"),
  deviceId: z.string().min(1).max(100),
  // May be omitted, null or blank; the plant is then looked up by deviceId.
  plant: z.preprocess(
    (v) => (v === null || (typeof v === "string" && !v.trim()) ? undefined : v),
    z.string().max(10).regex(/^[A-Za-z0-9]+$/).optional(),
  ),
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

// A reading with no plant would be invisible to operators, so an unmapped device is rejected.
async function mappedPlant(deviceId: string): Promise<string> {
  const plant = scaleDevicePlant(await opsDb(), deviceId);
  if (!plant)
    throw new HttpError(
      `Device "${deviceId}" is not mapped to a plant. Send a plant code or ask the administrator to add the device.`,
    );
  return plant;
}

// POST — called by the scale bridge agent to push a new reading
export async function POST(request: Request) {
  try {
    try {
      checkApiKey(request);
    } catch (e) {
      throw new HttpError(e instanceof Error ? e.message : "Invalid or missing API key.", 401);
    }
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      throw new HttpError("The request body must be valid JSON.", 400);
    }
    const { transType, ...parsed } = schema.parse(json);
    const direction = normalizeDirection(transType);
    const plant = parsed.plant ?? (await mappedPlant(parsed.deviceId));
    // Readings are stored in kilograms; a weight sent in tonnes is converted (12.4505 t = 12450.5 kg).
    const weightKg = Math.round(parsed.weightKg * (parsed.unit === "t" ? 1000 : 1) * 100) / 100;
    if (weightKg <= 0 || weightKg > 200000)
      throw new HttpError("The weight must be greater than zero and no more than 200,000 kg.", 400);
    const body = { ...parsed, weightKg, unit: "kg" as const };
    const reading = {
      ...body,
      plant,
      ...(direction ? { direction } : {}),
      receivedAt: new Date().toISOString(),
    };
    await saveScaleReading(reading);
    return Response.json({ ok: true, receivedAt: reading.receivedAt, plant, weightKg });
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json(
        { error: "Check the request fields.", details: e.issues.map((i) => i.path.join(".") + ": " + i.message) },
        { status: 400 },
      );
    return apiError(e);
  }
}
