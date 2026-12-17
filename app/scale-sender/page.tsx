"use client";

import { useState } from "react";

export default function ScaleSender() {
  const [plant, setPlant] = useState("PAG");
  const [deviceId, setDeviceId] = useState("SCALE-01");
  const [weightKg, setWeightKg] = useState("");
  const [unit, setUnit] = useState("kg");
  const [transType, setTransType] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [transNumber, setTransNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const payload = {
    deviceId: deviceId.trim() || "SCALE-01",
    weightKg: parseFloat(weightKg) || 0,
    unit,
    ...(plant.trim() ? { plant: plant.trim().toUpperCase() } : {}),
    ...(transType ? { transType } : {}),
    ...(date ? { date } : {}),
    ...(time ? { time } : {}),
    ...(transNumber.trim() ? { transNumber: transNumber.trim() } : {}),
  };

  const send = async () => {
    if (!deviceId.trim()) { setResult({ ok: false, message: "Device ID is required." }); return; }
    const kg = parseFloat(weightKg);
    if (!weightKg || isNaN(kg) || kg <= 0) { setResult({ ok: false, message: "Enter a valid weight." }); return; }

    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/scale-reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const sent = (await res.json()) as { plant?: string };
        setResult({ ok: true, message: `Sent: [${sent.plant ?? "no plant"}] ${deviceId.trim()} — ${kg.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}` });
      } else {
        const body = await res.json().catch(() => ({}));
        setResult({ ok: false, message: (body as { error?: string }).error ?? `Error ${res.status}` });
      }
    } catch {
      setResult({ ok: false, message: "Network error — could not reach the server." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 400, margin: "60px auto", padding: "0 20px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: "1.25rem", fontWeight: 600, marginBottom: 6, color: "#1f4a39" }}>Scale Reading Sender</h1>
      <p style={{ fontSize: ".875rem", color: "#7a9080", marginBottom: 28 }}>
        Send a weighbridge reading to the truck scale system.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <label style={labelStyle}>
          Plant Code <span style={{ fontWeight: 400, color: "#9ab0a0" }}>(optional; blank uses the device mapping)</span>
          <input
            style={inputStyle}
            value={plant}
            onChange={(e) => setPlant(e.target.value.toUpperCase())}
            placeholder="e.g. PAG"
            maxLength={10}
          />
        </label>

        <label style={labelStyle}>
          Device ID
          <input
            style={inputStyle}
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            placeholder="e.g. SCALE-01"
            maxLength={100}
          />
        </label>

        <label style={labelStyle}>
          Weight
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input
              style={{ ...inputStyle, marginTop: 0, flex: 1 }}
              type="number"
              min={0}
              step="0.01"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              placeholder="e.g. 12500"
            />
            <select
              style={{ ...inputStyle, marginTop: 0, width: 70 }}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            >
              <option value="kg">kg</option>
              <option value="t">t</option>
            </select>
          </div>
        </label>

        <label style={labelStyle}>
          Trans Type <span style={{ fontWeight: 400, color: "#9ab0a0" }}>(optional)</span>
          <select
            style={inputStyle}
            value={transType}
            onChange={(e) => setTransType(e.target.value)}
          >
            <option value="">— not specified —</option>
            <option value="Delivery">Delivery (Inbound)</option>
            <option value="Withdrawal">Withdrawal (Outbound)</option>
          </select>
        </label>

        <label style={labelStyle}>
          Date <span style={{ fontWeight: 400, color: "#9ab0a0" }}>(optional)</span>
          <input
            style={inputStyle}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>

        <label style={labelStyle}>
          Time <span style={{ fontWeight: 400, color: "#9ab0a0" }}>(optional)</span>
          <input
            style={inputStyle}
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>

        <label style={labelStyle}>
          Trans Number <span style={{ fontWeight: 400, color: "#9ab0a0" }}>(optional)</span>
          <input
            style={inputStyle}
            value={transNumber}
            onChange={(e) => setTransNumber(e.target.value)}
            placeholder="e.g. TXN-20261125-001"
            maxLength={100}
          />
        </label>

        <div style={{ background: "#f4f8f5", border: "1px solid #d4dfd7", borderRadius: 5, padding: "10px 12px", fontSize: ".8rem", color: "#7a9080", fontFamily: "monospace", wordBreak: "break-all" }}>
          {JSON.stringify({
            deviceId: deviceId.trim() || "SCALE-01",
            weightKg: parseFloat(weightKg) || 0,
            unit,
            plant: plant.trim().toUpperCase(),
            transType: transType || "Delivery",
            date: date || "YYYY-MM-DD",
            time: time || "HH:MM",
            transNumber: transNumber.trim() || "TXN-001",
          })}
        </div>

        <button
          style={busy ? { ...btnStyle, opacity: 0.6, cursor: "not-allowed" } : btnStyle}
          disabled={busy}
          onClick={send}
        >
          {busy ? "Sending…" : "Send Reading"}
        </button>

        {result && (
          <div style={{
            padding: "12px 14px",
            borderRadius: 6,
            fontSize: ".875rem",
            background: result.ok ? "#edf5f0" : "#fbe9ec",
            color: result.ok ? "#1f4a39" : "#a0293e",
            border: `1px solid ${result.ok ? "#b8d9c8" : "#e8b4ba"}`,
          }}>
            {result.message}
          </div>
        )}
      </div>
    </main>
  );
}

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  fontSize: ".875rem",
  fontWeight: 550,
  color: "#4d6759",
};

const inputStyle: React.CSSProperties = {
  marginTop: 8,
  padding: "10px 12px",
  border: "1px solid #d4dfd7",
  borderRadius: 5,
  fontSize: ".9375rem",
  color: "#3a5946",
  background: "white",
};

const btnStyle: React.CSSProperties = {
  padding: "12px",
  background: "#215e46",
  color: "white",
  border: "none",
  borderRadius: 6,
  fontSize: ".9375rem",
  fontWeight: 600,
  cursor: "pointer",
  marginTop: 4,
};
