import { appStore } from "./blob-storage";

export type ScaleReading = {
  weightKg: number;
  unit: "kg" | "t";
  deviceId: string;
  receivedAt: string;
  plant?: string;
  direction?: "inbound" | "outbound";
  date?: string;
  time?: string;
  transNumber?: string;
};

const PREFIX = "scale-device-";
const STALE_MS = 5 * 60 * 1000; // reading older than 5 minutes is considered stale

function deviceKey(deviceId: string, plant?: string) {
  const id = deviceId.replace(/[^A-Za-z0-9_-]/g, "_");
  return plant ? PREFIX + plant.toUpperCase() + "-" + id : PREFIX + id;
}

export async function saveScaleReading(reading: ScaleReading) {
  const store = appStore();
  const key = deviceKey(reading.deviceId, reading.plant);
  const existing = await store.getWithMetadata(key, { type: "json" });
  if (existing) {
    await store.setJSON(key, reading, { onlyIfMatch: existing.etag });
  } else {
    await store.setJSON(key, reading, { onlyIfNew: true });
  }
  // Remove old plant-less key for this device so duplicates don't accumulate
  if (reading.plant) {
    const oldKey = deviceKey(reading.deviceId);
    await store.delete(oldKey).catch(() => {});
  }
}

export async function getScaleReading(deviceId: string, plant?: string): Promise<ScaleReading | null> {
  const entry = await appStore().getWithMetadata(deviceKey(deviceId, plant), { type: "json" });
  if (!entry) return null;
  return entry.data as ScaleReading;
}

export async function getAllScaleReadings(): Promise<ScaleReading[]> {
  const store = appStore();
  const list = await store.list({ prefix: PREFIX });
  const readings = await Promise.all(
    list.blobs.map(async (blob) => {
      const entry = await store.getWithMetadata(blob.key, { type: "json" });
      return entry ? (entry.data as ScaleReading) : null;
    }),
  );
  const all = readings.filter(Boolean) as ScaleReading[];
  // Deduplicate: old keys (no plant) and new keys (with plant) can coexist for the
  // same device during transition. Keep only the most recent per plant+deviceId pair.
  const seen = new Map<string, ScaleReading>();
  for (const r of all) {
    const key = (r.plant ?? "") + "|" + r.deviceId;
    const existing = seen.get(key);
    if (!existing || Date.parse(r.receivedAt) > Date.parse(existing.receivedAt)) {
      seen.set(key, r);
    }
  }
  return [...seen.values()];
}

export async function clearScaleReading(deviceId: string, plant?: string): Promise<void> {
  await appStore().delete(deviceKey(deviceId, plant));
}

// kept for backward compat — returns the single most-recent reading across all devices
export async function getLatestScaleReading(): Promise<ScaleReading | null> {
  const all = await getAllScaleReadings();
  if (!all.length) return null;
  return all.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))[0];
}

export function isStale(reading: ScaleReading): boolean {
  return Date.now() - Date.parse(reading.receivedAt) > STALE_MS;
}

export function checkApiKey(request: Request): void {
  const expected = process.env.SCALE_API_KEY;
  if (!expected) return; // no key configured — open access (dev/test)
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (token !== expected)
    throw Object.assign(new Error("Invalid or missing API key."), { status: 401 });
}
