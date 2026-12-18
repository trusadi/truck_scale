import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const uri = (text) => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const bridge = uri(`
  export const checkApiKey = () => { if (globalThis.badKey) throw Object.assign(new Error("Invalid or missing API key."), { status: 401 }); };
  export const isStale = (reading) => !!reading.old;
  export const getAllScaleReadings = async () => globalThis.readings ?? [];
  export const saveScaleReading = async (reading) => { globalThis.savedReading = reading; };
`);
const server = uri(`
  export class HttpError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
  export const identity = async () => ({ isAdmin: true });
  export const apiError = (e) => Response.json({ error: e.message }, { status: e.status ?? 503 });
`);
const store = uri(`
  export const opsDb = async () => ({});
  export const scaleDevicePlant = (db, deviceId) => ({ "SCALE-PAG-01": "PAG", "SCALE-02": "CEB" })[deviceId];
`);
const route = await import(
  uri(
    ts
      .transpileModule(fs.readFileSync(new URL("../app/api/scale-reading/route.ts", import.meta.url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      })
      .outputText.replace('"zod"', JSON.stringify(import.meta.resolve("zod")))
      .replace('"@/lib/scale-bridge"', JSON.stringify(bridge))
      .replace('"@/lib/operations-server"', JSON.stringify(server))
      .replace('"@/lib/operations-store"', JSON.stringify(store)),
  )
);

async function send(extra) {
  globalThis.savedReading = undefined;
  const response = await route.POST(
    new Request("http://localhost/api/scale-reading", {
      method: "POST",
      body: JSON.stringify({ weightKg: 12450, deviceId: "SCALE-PAG-01", ...extra }),
    }),
  );
  return { status: response.status, body: await response.json(), saved: globalThis.savedReading };
}

test("an omitted, null or blank plant is looked up by device ID", async () => {
  for (const extra of [{}, { plant: null }, { plant: "" }, { plant: "  " }]) {
    const { status, body, saved } = await send(extra);
    assert.equal(status, 200);
    assert.equal(saved.plant, "PAG");
    assert.equal(body.plant, "PAG");
  }
  assert.equal((await send({ deviceId: "SCALE-02" })).saved.plant, "CEB");
});

test("a plant that is sent takes priority over the mapping", async () => {
  assert.equal((await send({ plant: "DAV" })).saved.plant, "DAV");
  assert.equal((await send({ plant: "DAV", deviceId: "UNKNOWN" })).saved.plant, "DAV");
});

test("an unmapped device with no plant is rejected and nothing is saved", async () => {
  const { status, body, saved } = await send({ deviceId: "UNKNOWN" });
  assert.equal(status, 400);
  assert.match(body.error, /not mapped to a plant/);
  assert.equal(saved, undefined);
});

test("a malformed plant is still rejected", async () => {
  const { status, saved } = await send({ plant: "PA G!" });
  assert.equal(status, 400);
  assert.equal(saved, undefined);
});

test("a weight sent in tonnes is stored in kilograms", async () => {
  const t = await send({ weightKg: 12.4505, unit: "t" });
  assert.equal(t.status, 200);
  assert.equal(t.saved.weightKg, 12450.5);
  assert.equal(t.saved.unit, "kg");
  assert.equal(t.body.weightKg, 12450.5);
  assert.equal((await send({ weightKg: 12450, unit: "kg" })).saved.weightKg, 12450);
  assert.equal((await send({ weightKg: 12450 })).saved.weightKg, 12450);
  const tooHeavy = await send({ weightKg: 201, unit: "t" });
  assert.equal(tooHeavy.status, 400);
  assert.equal(tooHeavy.saved, undefined);
});

test("a wrong API key is 401 and a malformed request is 400, not 503", async () => {
  globalThis.badKey = true;
  const denied = await send({});
  globalThis.badKey = false;
  assert.equal(denied.status, 401);
  assert.equal(denied.saved, undefined);
  const invalid = await send({ weightKg: -5 });
  assert.equal(invalid.status, 400);
  assert.ok(Array.isArray(invalid.body.details));
  const badUnit = await send({ unit: "lb" });
  assert.equal(badUnit.status, 400);
  const badJson = await route.POST(new Request("http://localhost/api/scale-reading", { method: "POST", body: "{nope" }));
  assert.equal(badJson.status, 400);
});

test("stale readings are not returned to the weighing screen", async () => {
  globalThis.readings = [{ deviceId: "FRESH", plant: "PAG" }, { deviceId: "OLD", plant: "PAG", old: true }];
  const body = await (await route.GET(new Request("http://localhost/api/scale-reading"))).json();
  assert.deepEqual(body.readings.map((r) => r.deviceId), ["FRESH"]);
});
