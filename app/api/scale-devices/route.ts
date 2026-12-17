import { z } from "zod";
import { apiError, checkOrigin, HttpError, identity } from "@/lib/operations-server";
import { listScaleDevices, opsDb, removeScaleDevice, saveScaleDevice } from "@/lib/operations-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deviceId = z.string().trim().min(1).max(100);
const schema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("save"),
      deviceId,
      plant: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/),
    })
    .strict(),
  z.object({ kind: z.literal("remove"), deviceId }).strict(),
]);

async function administrator(request: Request) {
  const actor = await identity(request);
  if (!actor.isAdmin)
    throw new HttpError("Only the administrator can manage scale devices.", 403);
  return actor;
}
const devices = async () =>
  Response.json({ devices: listScaleDevices(await opsDb()) }, { headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  try {
    await administrator(request);
    return await devices();
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await administrator(request);
    const body = schema.parse(await request.json());
    const db = await opsDb();
    if (body.kind === "save") saveScaleDevice(db, body.deviceId, body.plant, actor.email);
    else removeScaleDevice(db, body.deviceId);
    return await devices();
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json({ error: "Check the required fields." }, { status: 400 });
    return apiError(e);
  }
}
