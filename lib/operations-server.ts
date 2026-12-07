import { HttpError } from "./http-error";
export { HttpError } from "./http-error";
import {
  canOperate,
  expectedWeightForLine,
  type Actor,
  type Command,
  type Reading,
  type Visit,
} from "./operations";
import {
  applyAndSave,
  getNotification,
  getVisit,
  loadConfig,
  opsDb,
  recordChange,
  updateNotification,
  viewFor,
  writeTransaction,
  type Versions,
} from "./operations-store";
import { loadUsers, readCookie, verifySessionCookie, SESSION_COOKIE_NAME } from "./auth-server";
import { mailerConfigured, sendMail } from "./mailer";
import { issueEmailApprovalLinks } from "./email-approval";

export async function identity(request: Request): Promise<Actor> {
  const session = await verifySessionCookie(readCookie(request, SESSION_COOKIE_NAME));
  if (!session) throw new HttpError("Please sign in to continue.", 401);
  const doc = await loadUsers();
  const user = doc.users.find((u) => u.email === session.email && u.active);
  if (!user) throw new HttpError("Please sign in to continue.", 401);
  return {
    email: user.email,
    name: user.name,
    isAdmin: user.role === "admin",
    role: user.role,
    plant: (user.role === "admin" ? "ALL" : user.plant) as Actor["plant"],
    direction: user.direction,
  };
}
function firstHeaderValue(value: string | null) {
  return value?.split(",", 1)[0]?.trim().toLowerCase() ?? "";
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  let originUrl: URL | null = null;
  try {
    originUrl = origin ? new URL(origin) : null;
  } catch {}
  const requestUrl = new URL(request.url);
  const allowedHosts = new Set(
    [
      firstHeaderValue(request.headers.get("x-forwarded-host")),
      firstHeaderValue(request.headers.get("host")),
      requestUrl.host.toLowerCase(),
    ].filter(Boolean),
  );
  const invalid =
    !originUrl ||
    !["http:", "https:"].includes(originUrl.protocol) ||
    !allowedHosts.has(originUrl.host.toLowerCase()) ||
    request.headers.get("sec-fetch-site") === "cross-site";
  if (invalid)
    throw new HttpError(
      "This request must come from the truck scale.",
      403,
    );
}
export const capabilities = async () => ({
  emailConfigured: await mailerConfigured(),
  scaleConfigured: true,
  sapConnected: false,
  externalDriverAccess: true,
});
export async function operatorView(actor: Actor) {
  return { ...viewFor(await opsDb(), actor), actor, capabilities: await capabilities() };
}
export async function visitFor(id: string) {
  return getVisit(await opsDb(), id);
}
export async function sendNotification(
  id: string,
  actor?: Actor,
  origin = "",
  notifyRecipient?: string,
  notifyRemarks?: string,
) {
  const db = await opsDb();
  const notification = getNotification(db, id);
  if (!notification) throw new HttpError("Notification was not found.", 404);
  const visit = getVisit(db, notification.visitId);
  if (!visit || (actor && !canOperate(actor, visit)))
    throw new HttpError("This action is unavailable.", 403);
  if (!notification.to.length)
    throw new HttpError("No supervisor is configured for this site and direction.", 503);
  if (!loadConfig(db).config.emailEnabled || !(await mailerConfigured()))
    throw new HttpError(
      "Email sending is not turned on. Configure and enable it in Settings.",
      503,
    );
  const recipients = notifyRecipient
    ? notification.to.filter((r) => r.toLowerCase() === notifyRecipient.toLowerCase())
    : notification.to;
  if (!recipients.length)
    throw new HttpError("The selected recipient is not assigned to this notification.", 400);
  for (const recipient of recipients) {
    const links = await issueEmailApprovalLinks(visit.id, recipient, origin);
    const result = visit.result!;
    const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const lineRows = visit.lines.map((l) => {
      const parts = [l.document, l.material, l.description].filter(Boolean).join(" · ");
      return `  ${parts || "(no details)"} — expected ${fmt(expectedWeightForLine(l))} kg`;
    });
    const text = [
      "A weight exception requires your decision.",
      "",
      "DELIVERY DETAILS",
      `Truck plate : ${visit.plate}`,
      `Site        : ${visit.plant}`,
      `Direction   : ${visit.direction}`,
      `Date        : ${visit.date}`,
      visit.ticket ? `Queue ticket: ${visit.ticket}` : "",
      "",
      "WEIGHT SUMMARY",
      `Expected net: ${fmt(result.expected)} kg`,
      `Measured net: ${fmt(result.net)} kg`,
      `Variance    : ${fmt(result.variance)} kg (${result.percent.toFixed(2)}%)`,
      "",
      "PRODUCTS / DOCUMENTS",
      ...lineRows,
      "",
      ...(notifyRemarks ? ["", "REMARKS", notifyRemarks] : []),
      "",
      "Review the delivery and submit your decision:",
      "Approve: " + links.approve,
      "Reject:  " + links.reject,
      "",
      "These links expire in 48 hours and can be used once. A decision reason is required.",
    ].filter(Boolean).join("\n");
    const htmlLineRows = visit.lines.map((l) => {
      const parts = [l.document, l.material, l.description].filter(Boolean).map(esc).join(" · ");
      return `<tr><td style="padding:4px 8px;border-bottom:1px solid #e2ebe5">${parts || "<em>no details</em>"}</td><td style="padding:4px 8px;border-bottom:1px solid #e2ebe5;text-align:right;white-space:nowrap">${fmt(expectedWeightForLine(l))} kg</td></tr>`;
    }).join("");
    const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f7f5;font-family:Segoe UI,Arial,sans-serif;color:#18352c">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #d4e0d9">
  <tr><td style="background:#216247;padding:20px 28px"><p style="margin:0;color:#ffffff;font-weight:700;font-size:13px;letter-spacing:.05em">SMF TRUCK SCALE</p><h1 style="margin:4px 0 0;color:#ffffff;font-size:22px">Weight exception — decision required</h1></td></tr>
  <tr><td style="padding:24px 28px">
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px">
      <tr><td colspan="2" style="padding-bottom:6px;font-weight:700;color:#47715e;font-size:12px;letter-spacing:.06em;text-transform:uppercase">Delivery details</td></tr>
      <tr><td style="padding:3px 0;width:140px;color:#6b8878">Truck plate</td><td style="padding:3px 0;font-weight:600">${esc(visit.plate)}</td></tr>
      <tr><td style="padding:3px 0;color:#6b8878">Site</td><td style="padding:3px 0">${esc(visit.plant)}</td></tr>
      <tr><td style="padding:3px 0;color:#6b8878">Direction</td><td style="padding:3px 0">${esc(visit.direction)}</td></tr>
      <tr><td style="padding:3px 0;color:#6b8878">Date</td><td style="padding:3px 0">${esc(visit.date)}</td></tr>
      ${visit.ticket != null ? `<tr><td style="padding:3px 0;color:#6b8878">Queue ticket</td><td style="padding:3px 0">${visit.ticket}</td></tr>` : ""}
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px">
      <tr><td colspan="2" style="padding-bottom:6px;font-weight:700;color:#47715e;font-size:12px;letter-spacing:.06em;text-transform:uppercase">Weight summary</td></tr>
      <tr><td style="padding:3px 0;width:140px;color:#6b8878">Expected net</td><td style="padding:3px 0">${fmt(result.expected)} kg</td></tr>
      <tr><td style="padding:3px 0;color:#6b8878">Measured net</td><td style="padding:3px 0">${fmt(result.net)} kg</td></tr>
      <tr><td style="padding:3px 0;color:#6b8878">Variance</td><td style="padding:3px 0;font-weight:600;color:#b42335">${fmt(result.variance)} kg (${result.percent.toFixed(2)}%)</td></tr>
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;border:1px solid #e2ebe5;border-radius:6px;border-collapse:separate">
      <tr><th colspan="2" style="padding:6px 8px;text-align:left;font-weight:700;color:#47715e;font-size:12px;letter-spacing:.06em;text-transform:uppercase;border-bottom:1px solid #e2ebe5">Products / documents</th></tr>
      ${htmlLineRows}
    </table>
    ${notifyRemarks ? `<div style="margin-bottom:20px;padding:12px 14px;background:#f4f7f5;border-left:3px solid #216247;border-radius:4px"><p style="margin:0 0 4px;font-weight:700;color:#47715e;font-size:12px;letter-spacing:.06em;text-transform:uppercase">Remarks</p><p style="margin:0">${esc(notifyRemarks)}</p></div>` : ""}
    <p style="margin:0 0 16px;color:#47715e">Review the delivery details above and submit your decision. A written reason is required.</p>
    <table cellpadding="0" cellspacing="0"><tr>
      <td style="padding-right:12px"><a href="${links.approve}" style="display:inline-block;padding:12px 24px;background:#216247;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;font-size:15px">Approve</a></td>
      <td><a href="${links.reject}" style="display:inline-block;padding:12px 24px;background:#a52a3a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:700;font-size:15px">Reject</a></td>
    </tr></table>
    <p style="margin:16px 0 0;font-size:12px;color:#8aaa98">These links expire in 48 hours and can each be used once.</p>
  </td></tr>
</table></td></tr></table>
</body></html>`;
    await sendMail({ to: recipient, subject: notification.subject, text, html });
  }
  writeTransaction(db, () => {
    const latest = getNotification(db, id)!;
    updateNotification(db, { ...latest, status: "sent", sentAt: new Date().toISOString() });
    recordChange(db);
  });
}
export async function getReading(
  v: Visit,
  body: {
    source?: string;
    weightKg?: number;
    reason?: string;
    deviceId?: string;
  },
  actor: Actor,
): Promise<Reading> {
  const at = new Date().toISOString();
  if (body.source === "manual")
    return {
      kg: Math.round((body.weightKg ?? NaN) * 100) / 100,
      at,
      source: "manual",
      device: "Manual entry",
      by: actor.email,
      reason: (body.reason ?? "").trim(),
    };
  if (body.source === "scale") {
    const { getScaleReading, getAllScaleReadings, getLatestScaleReading, clearScaleReading, isStale } = await import("./scale-bridge");
    let reading: Awaited<ReturnType<typeof getLatestScaleReading>>;
    if (body.deviceId) {
      reading = await getScaleReading(body.deviceId, actor.isAdmin ? undefined : actor.plant);
      if (!reading && actor.isAdmin) {
        const all = await getAllScaleReadings();
        reading = all.find((r) => r.deviceId === body.deviceId) ?? null;
      }
    } else {
      reading = await getLatestScaleReading();
    }
    if (!reading) throw new HttpError("No weight reading from the weighbridge yet.", 503);
    if (isStale(reading)) throw new HttpError("The weighbridge reading is too old. Wait for a fresh reading.", 503);
    await clearScaleReading(reading.deviceId, reading.plant);
    return { kg: Math.round(reading.weightKg * 100) / 100, at, source: "scale" as const, device: reading.deviceId, by: actor.email, reason: "" };
  }
  throw new HttpError("Select a weight capture method.");
}
export async function mutate(command: Command, actor: Actor, versions: Versions) {
  const emailConfigured = await mailerConfigured();
  applyAndSave(await opsDb(), command, actor, new Date().toISOString(), emailConfigured, versions);
  return await operatorView(actor);
}
export function apiError(error: unknown) {
  if (!(error instanceof HttpError))
    console.error(
      "Truck scale error",
      error instanceof Error ? error.message : "Unknown error",
    );
  const status = error instanceof HttpError ? error.status : 503;
  return Response.json(
    {
      error:
        error instanceof HttpError
          ? error.message
          : "The service is unavailable. Please try again.",
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}



