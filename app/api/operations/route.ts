import { z } from "zod";
import { canOperate, type Command } from "@/lib/operations";
import {
  apiError,
  checkOrigin,
  getReading,
  HttpError,
  identity,
  mutate,
  operatorView,
  sendNotification,
  visitFor,
} from "@/lib/operations-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const actor = await identity(request);
    return Response.json(await operatorView(actor), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return apiError(e);
  }
}
const schema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    version: z.number().int().nonnegative().optional(),
    configRevision: z.number().int().nonnegative().optional(),
    kind: z.enum([
      "checkin",
      "call",
      "send",
      "hold",
      "resume",
      "handling_done",
      "capture",
      "approve",
      "reject",
      "rescale",
      "cancel_delivery",
      "reinstate",
      "complete",
      "renew_qr",
      "settings",
      "notify",
      "add_recipient",
      "remove_recipient",
      "add_material",
      "add_company",
      "remove_company",
      "add_site",
      "remove_site",
      "toggle_site_packaging",
      "update_material",
      "save_print_draft",
    ]),
    id: z.string().max(100).optional(),
    plate: z.string().max(20).optional(),
    driver: z.string().max(100).optional(),
    carrier: z.string().max(150).optional(),
    reason: z.string().max(1000).optional(),
    source: z.enum(["manual", "scale"]).optional(),
    weightKg: z.number().positive().max(200000).optional(),
    deviceId: z.string().min(1).max(100).optional(),
    level: z.enum(["company", "plant", "material"]).optional(),
    company: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
    plant: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
    material: z.string().min(1).max(80).optional(),
    materialType: z.enum(["FG", "RM"]).optional(),
    materialCode: z.string().min(1).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._/\- ]*$/).optional(),
    materialDescription: z.string().min(1).max(150).optional(),
    direction: z.enum(["inbound", "outbound"]).optional(),
    rule: z
      .object({
        unit: z.enum(["kg", "percent"]),
        shortage: z.number().nonnegative().max(200000),
        excess: z.number().nonnegative().max(200000),
        version: z.number().int(),
      })
      .optional(),
    process: z
      .object({
        company: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/),
        direction: z.enum(["inbound", "outbound"]),
        version: z.number().int().nonnegative(),
        steps: z
          .array(
            z.object({
              id: z.enum([
                "queue",
                "initial_weigh",
                "product_handling",
                "product_weighing",
                "weight_check",
                "approval",
                "gate_exit",
              ]),
              label: z.string().min(1).max(80),
              enabled: z.boolean(),
              required: z.boolean(),
            }),
          )
          .length(7),
      })
      .optional(),
    emailEnabled: z.boolean().optional(),
    email: z.string().trim().toLowerCase().email().max(200).optional(),
    name: z.string().min(1).max(100).optional(),
    recipientPlant: z.string().min(1).max(10).optional(),
    recipientDirection: z.enum(["both", "inbound", "outbound"]).optional(),
    companyId: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
    companyName: z.string().min(1).max(100).optional(),
    siteId: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
    siteLabel: z.string().min(1).max(100).optional(),
    siteCompany: z.string().min(1).max(10).regex(/^[A-Za-z0-9]+$/).optional(),
    packagingWeight: z.number().nonnegative().max(200000).optional(),
    drNo: z.string().max(30).optional(),
    invoice: z.string().max(50).optional(),
    quantities: z.array(z.string().max(20)).max(50).optional(),
    packagingWeights: z.array(z.string().max(20)).max(50).optional(),
    totalPackagingKg: z.string().max(20).optional(),
    notifyRecipient: z.string().trim().toLowerCase().email().max(200).optional(),
    notifyRemarks: z.string().trim().max(1000).optional(),
  })
  .strict();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await identity(request);
    if (Number(request.headers.get("content-length") ?? 0) > 30000)
      throw new HttpError("Request is too large.", 413);
    const raw = await request.text();
    if (raw.length > 30000) throw new HttpError("Request is too large.", 413);
    const body = schema.parse(JSON.parse(raw));
    if (body.kind === "notify") {
      const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? new URL(request.url).protocol.replace(":", "");
      const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
      const publicOrigin = `${proto}://${host}`;
      await sendNotification(body.id ?? "", actor, publicOrigin, body.notifyRecipient, body.notifyRemarks);
      return Response.json(await operatorView(actor), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    const { revision: _revision, version, configRevision, ...fields } = body;
    const cmd: Command = fields;
    if (body.kind === "capture") {
      const v = await visitFor(body.id ?? "");
      if (!v || !canOperate(actor, v))
        throw new HttpError(
          "You are not authorized to weigh this delivery.",
          403,
        );
      if (version != null && v.version !== version)
        throw new HttpError(
          "The delivery was updated. Refresh and retry.",
          409,
        );
      if (!["first_weigh", "second_weigh"].includes(v.stage))
        throw new HttpError("This truck is not ready for weight capture.");
      cmd.reading = await getReading(v, body, actor);
    }
    return Response.json(await mutate(cmd, actor, { version, configRevision }), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json(
        {
          error: "Check the required fields and numeric values.",
          details: e.issues.map((i) => i.path.join(".") + ": " + i.message),
        },
        { status: 400 },
      );
    return apiError(e);
  }
}

