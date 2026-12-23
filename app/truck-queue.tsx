"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Download,
  Factory,
  FileText,
  ListOrdered,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Monitor,
  Package,
  Pause,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  Truck as TruckIcon,
  Upload,
  UserCircle,
  X,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import QRCode from "qrcode";
import { PLANTS } from "@/lib/truck-queue";
import { parseInboundWorkbook, type InboundImportRow } from "@/lib/inbound-xlsx";
import {
  canApprove,
  canOperate,
  MAX_RECIPIENTS_PER_SITE,
  clock,
  currentProcessStep,
  kg,
  processFor,
  processKey,
  productTicket,
  resolveTolerance,
  STAGES,
  ticket,
  toleranceRuleKey,
  type Actor,
  type Direction,
  type Notification,
  type Operations,
  type ProcessTemplate,
  type Role,
  type Rule,
  type ToleranceLevel,
  type Visit,
  type VisitLine,
} from "@/lib/operations";
import type { PlantScope, PublicUserRecord } from "@/lib/auth";

type Workspace = Operations & {
  configRevision: number;
  actor: Actor;
  capabilities: {
    emailConfigured: boolean;
    scaleConfigured: boolean;
    sapConnected: boolean;
    externalDriverAccess: boolean;
  };
};
type View =
  | "queue"
  | "inbound"
  | "outbound"
  | "approvals"
  | "tracking"
  | "settings";
type Input = Record<string, unknown>;
type InboundEditDraft = {
  id: string;
  direction: "inbound" | "outbound";
  date: string;
  time: string;
  supplier: string;
  plate: string;
  truckType: string;
  hauler: string;
  driver: string;
  driverId: string;
  helperName: string;
  helperId: string;
  contact: string;
  lines: VisitLine[];
};
const statusClass = (v: Visit) =>
  ["cleared", "completed"].includes(v.stage)
    ? "status-sent"
    : ["approval", "held"].includes(v.stage)
      ? "status-held"
      : ["rejected", "cancelled"].includes(v.stage)
        ? "status-rejected"
        : ["called", "first_weigh", "second_weigh"].includes(v.stage)
          ? "status-called"
          : v.stage === "scheduled"
            ? "status-scheduled"
            : "status-waiting";
const stageLabel = (v: Visit) =>
  v.stage === "handling"
    ? v.direction === "inbound"
      ? "Unloading"
      : "Loading"
    : STAGES[v.stage];
function Badge({ visit }: { visit: Visit }) {
  return (
    <span className={"status " + statusClass(visit)}>{stageLabel(visit)}</span>
  );
}
function Pick({
  value,
  onChange,
  label,
  children,
  className = "",
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}
function WeightResult({
  visit,
  state,
  draft,
}: {
  visit: Visit;
  state: Workspace;
  draft?: { quantities: string[]; packagingWeights: string[]; totalPackagingKg?: string };
}) {
  const r = visit.result;
  const packagingActive = !!state.sites.find((site) => site.id === visit.plant)?.netOfPackaging;
  const packaging = draft ?? {
    quantities: visit.printDefaults?.quantities ?? [],
    packagingWeights: visit.printDefaults?.packagingWeights ?? [],
  };
  const perProduct = visit.productTickets.map((ticket, index) =>
    netOfPackagingFor(ticket, index, ticket.result ?? (visit.productTickets.length === 1 ? r : null), packaging, packagingActive, state.materialCatalog ?? [], visit.productTickets.length === 1),
  );
  // The saved result is what the tolerance was checked on, so show it; before that, preview from the typed values.
  const netOfPkgTotal = r?.packagingKg
    ? r.net - r.packagingKg
    : perProduct.length && perProduct.every((value) => value !== null)
      ? perProduct.reduce<number>((sum, value) => sum + (value ?? 0), 0)
      : null;
  const shownVariance = netOfPkgTotal !== null && r ? netOfPkgTotal - r.expected : r?.variance ?? 0;
  const shownPercent = netOfPkgTotal !== null && r ? (r.expected ? (shownVariance / r.expected) * 100 : 0) : r?.percent ?? 0;
  if (!r)
    return (
      <div className="comparison-empty">
        <Scale size={24} />
        <div>
          <strong>Net weight comparison</strong>
          <p>
            Complete the initial truck weight and every product ticket to
            calculate net cargo weight and check the matched tolerances.
          </p>
        </div>
      </div>
    );
  return (
    <section
      className={
        "weight-result " +
        (r.within || visit.decision?.outcome === "approved"
          ? "result-good"
          : "result-exception")
      }
    >
      <div className="result-header">
        <h3>
          {r.within
            ? "Within tolerance"
            : visit.decision
              ? "Exception " + visit.decision.outcome
              : "Supervisor approval required"}
        </h3>
        <Badge visit={visit} />
      </div>
      <div className="result-numbers" style={packagingActive ? { gridTemplateColumns: "repeat(4,1fr)" } : undefined}>
        <div>
          <span>Expected net</span>
          <strong>
            {kg(r.expected)} <small>kg</small>
          </strong>
        </div>
        <div>
          <span>Actual net</span>
          <strong>
            {kg(r.net)} <small>kg</small>
          </strong>
        </div>
        {packagingActive && (
          <div>
            <span>Net of packaging</span>
            <strong>
              {netOfPkgTotal !== null ? kg(netOfPkgTotal) : "—"} <small>kg</small>
            </strong>
            {netOfPkgTotal !== null && (
              <em>
                {netOfPkgTotal - r.expected >= 0 ? "+" : ""}
                {kg(netOfPkgTotal - r.expected)} vs expected
              </em>
            )}
          </div>
        )}
        <div>
          <span>Variance</span>
          <strong>
            {shownVariance > 0 ? "+" : ""}
            {kg(shownVariance)} <small>kg</small>
          </strong>
          <em>
            {shownPercent > 0 ? "+" : ""}
            {shownPercent.toFixed(2)}%
          </em>
        </div>
      </div>
      {packagingActive && netOfPkgTotal === null && (
        <div className="formula-line">
          Net of packaging: enter the bags and packaging weight (kg per bag) for every product, or set the material's packaging weight in the catalogue.
        </div>
      )}
      <div className="formula-line">
        {kg(r.gross)} kg loaded - {kg(r.tare)} kg empty ={" "}
        <strong>{kg(r.net)} kg net</strong>
      </div>
      <p className="tolerance-foot">
        {visit.productTickets.length > 1 ? (
          <>
            Each product ticket is checked independently using its matched
            material, plant, or company rule. Combined expected range:{" "}
            <strong>
              {kg(r.min)} to {kg(r.max)} kg
            </strong>
            .
          </>
        ) : (
          <>
            Allowed net range:{" "}
            <strong>{kg(r.min)} to {kg(r.max)} kg</strong>{" "}({r.rule.appliedLevel ?? "company"} rule v{r.rule.version}: -{r.rule.shortage}{r.rule.unit === "percent" ? "%" : " kg"} / +{r.rule.excess}{r.rule.unit === "percent" ? "%" : " kg"})
          </>
        )}
      </p>
      {visit.decision && (
        <div className="decision-note">
          <strong>
            {visit.decision.outcome === "approved" ? "Approved" : "Rejected"} by{" "}
            {visit.decision.by}
          </strong>
          <p>{visit.decision.reason}</p>
          <small>
            {new Date(visit.decision.at).toLocaleString("en-GB", {
              timeZone: "Asia/Manila",
            })}{" "}
            PHT
          </small>
        </div>
      )}
    </section>
  );
}

function ProductTicketList({
  visit,
  state,
  draft,
}: {
  visit: Visit;
  state: Workspace;
  // Live bag and packaging inputs on the weighing screen; saved values are used when omitted.
  draft?: { quantities: string[]; packagingWeights: string[]; totalPackagingKg?: string };
}) {
  const complete = visit.productTickets.filter((item) => item.result).length;
  const packagingActive = !!state.sites.find((site) => site.id === visit.plant)?.netOfPackaging;
  const packaging = draft ?? {
    quantities: visit.printDefaults?.quantities ?? [],
    packagingWeights: visit.printDefaults?.packagingWeights ?? [],
  };
  return (
    <section className="product-tickets">
      <div className="aside-heading">
        <div>
          <h3>Product weighing tickets</h3>
          <p className="small-description">
            {complete} of {visit.productTickets.length} completed  -  one ticket
            per material
          </p>
        </div>
        <span className="count-badge">
          {complete}/{visit.productTickets.length}
        </span>
      </div>
      <div className="product-ticket-list">
        {visit.productTickets.map((item, index) => {
          const active =
            index === visit.activeTicket &&
            ["handling", "second_weigh"].includes(visit.stage);
          return (
            <article
              key={item.id}
              className={active ? "product-ticket active-ticket" : "product-ticket"}
            >
              <span className="reading-number">{item.sequence}</span>
              <div className="product-ticket-copy">
                <strong>{item.line.description}</strong>
                <p>
                  {productTicket(visit, item)}  -  {item.line.material}  -  {item.line.type}{" "}
                  {item.line.document}/{item.line.item}
                </p>
                {item.result && (
                  <small>
                    Rule: {item.result.rule.appliedLevel}  - {" "}
                    {item.result.rule.appliedLabel}  -  v{item.result.rule.version}
                  </small>
                )}
              </div>
              <div className="product-ticket-weight">
                <span>Expected {kg(item.expectedKg)} kg</span>
                {item.result ? (
                  <>
                    <strong>{kg(item.result.net)} kg</strong>
                    {(() => {
                      const netOfPkg = netOfPackagingFor(item, index, item.result, packaging, packagingActive, state.materialCatalog ?? [], visit.productTickets.length === 1);
                      if (netOfPkg === null) return null;
                      const diff = netOfPkg - item.line.quantity;
                      return (
                        <span>
                          Net of packaging {kg(netOfPkg)} kg ({diff >= 0 ? "+" : ""}{kg(diff)} vs expected)
                        </span>
                      );
                    })()}
                    <em className={item.result.within ? "ticket-pass" : "ticket-fail"}>
                      {item.result.within ? "Within tolerance" : "Exception"}
                    </em>
                  </>
                ) : (
                  <em>{active ? "Current product" : "Pending"}</em>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function ProcessSteps({ state, visit }: { state: Workspace; visit: Visit }) {
  const steps = processFor(state, visit).steps.filter((step) => step.enabled);
  const current = currentProcessStep(visit);
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === current),
  );
  return (
    <div className="weigh-steps configured-steps">
      {steps.map((step, index) => {
        const done = visit.stage === "completed" || index < currentIndex;
        return (
          <div
            key={step.id}
            className={done ? "step-done" : index === currentIndex ? "step-current" : ""}
          >
            <span>{done ? <Check size={14} /> : index + 1}</span>
            {step.label}
          </div>
        );
      })}
    </div>
  );
}

type PrintDraft = {
  visitId: string;
  drNo: string;
  invoice: string;
  quantities: string[];
  packagingWeights: string[]; // per-line override in kg/unit; blank = use catalogue
  totalPackagingKg?: string; // assorted loads (one product ticket): total packaging kg, replaces bags x kg per bag
};

// Net weight minus the packaging (quantity x kg per unit). Shared by the printed pass and the weighing screen
// so both show the same figure; null when the site does not use it or the data is missing.
function netOfPackagingFor(
  ticket: Visit["productTickets"][number],
  index: number,
  result: { net: number } | null | undefined,
  draft: { quantities: string[]; packagingWeights?: string[]; totalPackagingKg?: string },
  active: boolean,
  materialCatalog: { code: string; packagingWeight?: number }[],
  singleTicket = false,
): number | null {
  const totalKg = Number(draft.totalPackagingKg);
  if (active && result && singleTicket && totalKg > 0) return result.net - Math.round(totalKg * 100) / 100;
  const catalogPkgKg = materialCatalog.find((m) => m.code.toUpperCase() === ticket.line.material.toUpperCase())?.packagingWeight ?? 0;
  const overridePkg = draft.packagingWeights?.[index];
  const pkgKgPerUnit = overridePkg !== undefined && overridePkg !== "" && Number(overridePkg) > 0
    ? Number(overridePkg)
    : catalogPkgKg;
  const qtyNum = Number(draft.quantities[index]) || 0;
  if (!active || !result || pkgKgPerUnit <= 0 || qtyNum <= 0) return null;
  return result.net - Math.round(qtyNum * pkgKgPerUnit);
}

function generateEntryExitPassHtml(
  visit: Visit,
  draft: PrintDraft,
  siteLabel: string,
  origin: string,
  netOfPackagingActive = false,
  materialCatalog: { code: string; packagingWeight?: number }[] = [],
): string {
  const esc = (s: string) =>
    (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const manilaStr = (iso: string) =>
    new Date(new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Manila" }));
  const fmtDate = (iso: string) => {
    const d = manilaStr(iso);
    return `${String(d.getDate()).padStart(2,"0")}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getFullYear()).slice(-2)}`;
  };
  const fmtTime = (iso: string) => {
    const d = manilaStr(iso);
    return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
  };
  const fmtDT = (iso: string) => `${fmtDate(iso)} ${fmtTime(iso)}`;
  const fmtKg = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " KG";
  const now = new Date().toISOString();

  const grossReading = visit.direction === "inbound" ? visit.readings[0] : visit.readings.at(-1);
  const tareReading  = visit.direction === "inbound" ? visit.readings.at(-1) : visit.readings[0];

  const docTypes = [...new Set(visit.lines.map(l => l.type))].join("/");
  const poStoNo  = [...new Set(visit.lines.map(l => l.document))].join(", ");
  const fromLabel = visit.direction === "inbound" ? (visit.origin || "") : siteLabel;
  const toLabel   = visit.direction === "inbound" ? siteLabel : "";
  const processType = visit.direction === "inbound" ? "INBOUND" : visit.direction === "outbound" ? "OUTBOUND" : "RETURN";
  const transNo  = visit.ticket != null
    ? (visit.direction === "inbound" ? "I-" : "O-") + String(visit.ticket).padStart(3, "0")
    : "";

  let disposition = "";
  if (visit.result) {
    const rmLines = visit.lines.filter((l) => l.materialType === "RM");
    const fgLines = visit.lines.filter((l) => l.materialType === "FG");
    // FG logic applies only when ALL typed lines are FG and there are no RM lines
    const isFgInbound = visit.direction === "inbound" && fgLines.length > 0 && rmLines.length === 0;
    // RM logic applies when ANY line is RM (RM wins for mixed visits)
    const isRmInbound = visit.direction === "inbound" && rmLines.length > 0;
    if (isFgInbound) {
      // If bags data is available, compare bags; otherwise fall back to weight
      const fgWithBags = fgLines.filter(l => l.expectedBags != null && l.actualBags != null);
      if (fgWithBags.length > 0) {
        disposition = fgWithBags.every(l => l.actualBags === l.expectedBags) ? "CLEARED" : "CLAIMS TO HAULER";
      } else {
        const v = visit.result.variance;
        if (Math.abs(v) < 0.000001) disposition = "CLEARED";
        else disposition = "CLAIMS TO HAULER";
      }
    } else if (isRmInbound) {
      // Any overage (positive variance) is cleared; a shortage beyond the 0.2% allowance is a claim.
      const av = visit.result.expected * 0.002;
      disposition = visit.result.variance > 0 || Math.abs(visit.result.variance) <= av + 0.000001 ? "CLEARED" : "CLAIMS TO HAULER";
    } else {
      if (visit.decision?.outcome === "approved" || visit.result.within) disposition = "CLEARED";
      else if (visit.result.variance < 0) disposition = "UNDERWEIGHT";
      else disposition = "OVERWEIGHT";
    }
  }
  const operatorName = visit.events.at(-1)?.by ?? "";

  const headerHtml = `
<div class="hdr">
  <div class="logo"><img src="${origin}/sanmiguel-logo.png" alt="San Miguel Foods"/></div>
  <div class="ttl"><h1>ENTRY / EXIT PASS</h1><p>${esc(siteLabel)}</p></div>
  <div class="pdate"><strong>DATE:</strong> ${fmtDate(now)}<br><strong>TIME:</strong> ${fmtTime(now)}:00</div>
</div>
<div class="box">
  <table class="it">
    <tr><td class="lb">PLATE NUMBER:</td><td class="vl">${esc(visit.plate)}</td><td class="lb">TRANSACTION NO.:</td><td>${esc(transNo)}</td></tr>
    <tr><td class="lb">DRIVER'S NAME:</td><td class="vl">${esc(visit.driver)}</td><td class="lb">PROCESS TYPE:</td><td>${esc(processType)}</td></tr>
    <tr><td class="lb">CONTACT:</td><td class="vl">${esc(visit.contact ?? "")}</td><td class="lb">FROM:</td><td>${esc(fromLabel)}</td></tr>
    <tr><td class="lb">HAULER:</td><td class="vl">${esc(visit.carrier ?? "")}</td><td class="lb">TO:</td><td>${esc(toLabel)}</td></tr>
    <tr><td class="lb">TRUCK TYPE:</td><td class="vl">${esc(visit.truckType ?? "")}</td><td></td><td></td></tr>
  </table>
</div>
<div class="box">
  <table class="dt">
    <tr><td class="lb">${esc(docTypes)} NO.:</td><td style="width:35%">${esc(poStoNo)}</td><td class="lb" style="width:12%">DR NO.:</td><td>${esc(draft.drNo)}</td></tr>
    <tr><td class="lb">INVOICE:</td><td colspan="3">${esc(draft.invoice)}</td></tr>
  </table>
</div>`;

  const footerHtml = `
<div class="box">
  <table class="dt">
    <tr><td class="lb" style="width:30%;text-decoration:underline">OPERATOR NAME:</td><td>${esc(operatorName)}</td></tr>
    <tr><td class="lb" style="text-decoration:underline">DISPOSITION:</td><td><strong>${esc(disposition)}</strong></td></tr>
    <tr><td class="lb" style="text-decoration:underline">REMARKS:</td><td>&nbsp;</td></tr>
  </table>
</div>
<div class="sig-row">
  <div class="sig-box">TRUCKSCALE OPERATOR/SHIPPING MANAGER SIGNATURE</div>
  <div class="sig-box">CERTIFIED TRUE &amp; CORRECT: DRIVER/HELPER SIGNATURE</div>
</div>`;

  const pages = visit.productTickets.map((tkt, i) => {
    const qty = draft.quantities[i] || "";
    const r = tkt.result ?? visit.result;
    const gross    = r ? fmtKg(r.gross) : "";
    const tare     = r ? fmtKg(r.tare)  : "";
    const net      = r ? fmtKg(r.net)   : "";
    const expected = fmtKg(tkt.line.quantity);
    const grossAt  = grossReading ? fmtDT(grossReading.at) : "";
    const tareAt   = tareReading  ? fmtDT(tareReading.at)  : "";
    const netOfPkg = netOfPackagingFor(tkt, i, r, draft, netOfPackagingActive, materialCatalog, visit.productTickets.length === 1);
    const netOfPkgStr = netOfPkg !== null ? fmtKg(netOfPkg) : "";
    const diffVal = r
      ? netOfPkg !== null
        ? netOfPkg - tkt.line.quantity        // packaging ON: NET OF PACKAGING - EXPECTED
        : r.net - tkt.line.quantity           // packaging OFF: NET - EXPECTED
      : null;
    const diff = diffVal !== null ? (diffVal >= 0 ? "+" : "") + diffVal.toFixed(2) : "";
    const tableHtml = `
<table class="items">
  <thead>
    <tr>
      <th style="width:30%">ITEM DESCRIPTION</th>
      <th style="width:11%">QUANTITY</th>
      <th style="width:16%">WEIGHT</th>
      <th style="width:19%">TRUCKSCALE WEIGHT</th>
      <th style="width:24%">DATE AND TIME</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td rowspan="5" style="vertical-align:middle;font-weight:bold">${esc(tkt.line.description)}${tkt.line.materialType ? `<br><span style="font-size:0.8em;font-weight:normal">${tkt.line.materialType === "RM" ? "Raw Material" : "Finished Goods"}</span>` : ""}</td>
      <td rowspan="5" style="vertical-align:middle;text-align:center">${esc(qty)}</td>
      <td class="wlbl">GROSS</td><td class="num">${gross}</td><td class="ctr">${grossAt}</td>
    </tr>
    <tr><td class="wlbl">TARE</td><td class="num">${tare}</td><td class="ctr">${tareAt}</td></tr>
    <tr><td class="wlbl">NET</td><td class="num">${net}</td><td class="ctr">${tareAt}</td></tr>
    <tr><td class="wlbl">NET OF PACKAGING</td><td class="num">${netOfPkgStr || "&nbsp;"}</td><td>&nbsp;</td></tr>
    <tr>
      <td class="wlbl">EXPECTED WEIGHT</td>
      <td class="num">${expected}</td>
      <td style="text-align:right;font-weight:bold">${diff ? "DIFFERENCE: " + diff : ""}</td>
    </tr>
  </tbody>
</table>`;
    return `<div class="page">${headerHtml}${tableHtml}${footerHtml}</div>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>Entry/Exit Pass - ${esc(visit.plate)}</title>
<style>
@page{size:A5 portrait;margin:0}
@media print{.noprint{display:none!important}.page{page-break-after:always}.page:last-child{page-break-after:avoid}}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#000;background:#fff;padding:4mm 3mm}
.page{margin-bottom:16px;padding-bottom:4px;border-bottom:2px dashed #ccc}
.page:last-child{border-bottom:none;margin-bottom:0}
.hdr{display:flex;align-items:center;justify-content:space-between;padding-bottom:4px;margin-bottom:4px;border-bottom:1.5pt solid #000}
.logo img{width:60px;height:auto}
.ttl{text-align:center;flex:1}
.ttl h1{font-size:11pt;font-weight:bold;letter-spacing:1px}
.ttl p{font-size:7.5pt}
.pdate{text-align:right;font-size:7.5pt;line-height:1.6}
.pdate strong{display:inline-block;width:36px}
.box{border:.75pt solid #000;padding:3px 4px;margin-bottom:3px}
.it{width:100%;border-collapse:collapse}
.it td{padding:1px 2px;font-size:7.5pt;vertical-align:top}
.it .lb{font-weight:bold;white-space:nowrap;width:22%;text-decoration:underline}
.it .vl{width:28%}
.dt{width:100%;border-collapse:collapse}
.dt td{padding:1px 2px;font-size:7.5pt}
.dt .lb{font-weight:bold;width:18%}
table.items{width:100%;border-collapse:collapse;margin-bottom:3px;font-size:7.5pt}
table.items th,table.items td{border:.75pt solid #000;padding:2px 3px}
table.items th{background:#e8e8e8;font-weight:bold;text-align:center;font-size:7pt}
.wlbl{font-weight:bold}
.num{text-align:right}
.ctr{text-align:center}
.sig-row{display:flex;justify-content:space-between;gap:10px;margin-top:68px}
.sig-box{flex:1;border-top:.75pt solid #000;padding-top:2px;text-align:center;font-size:6.5pt;font-weight:bold}
.noprint{text-align:center;padding:10px;display:flex;justify-content:center;gap:10px}
.noprint button{padding:6px 20px;font-size:10pt;cursor:pointer;border:1px solid #aaa;border-radius:4px}
.noprint .primary{background:#1a6e3c;color:#fff;border-color:#1a6e3c}
</style></head><body>
<div class="noprint">
  <button class="primary" onclick="window.print()">🖨 Print</button>
  <button onclick="window.close()">✕ Close</button>
</div>
${pages}
</body></html>`;
}

export default function TruckQueue({ today }: { today: string }) {
  const [state, setState] = useState<Workspace | null>(null),
    [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false),
    [view, setView] = useState<View>("queue");
  const [importRows, setImportRows] = useState<InboundImportRow[] | null>(null),
    [importError, setImportError] = useState(""),
    [importBusy, setImportBusy] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);

  type ManualLine = { item: string; material: string; product: string; quantity: string; materialType: "" | "RM" | "FG"; expectedBags: string; actualBags: string };
  type ManualForm = {
    date: string; time: string; docType: "PO" | "STO" | "DO" | "RD" | "SH" | "RS" | "SO" | "DD";
    document: string; supplier: string; plate: string;
    truckType: string; hauler: string; driver: string; driverId: string;
    helperName: string; helperId: string; contact: string;
    expectedGrossKg: string;
    lines: ManualLine[];
  };
  const blankManualForm = (): ManualForm => ({
    date: today, time: "08:00", docType: "PO",
    document: "", supplier: "", plate: "", truckType: "", hauler: "",
    driver: "", driverId: "", helperName: "", helperId: "", contact: "",
    expectedGrossKg: "",
    lines: [{ item: "1", material: "", product: "", quantity: "", materialType: "", expectedBags: "", actualBags: "" }],
  });
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [importEntry, setImportEntry] = useState<"excel" | "manual">("excel");
  const [manualForm, setManualForm] = useState<ManualForm>(blankManualForm);
  const setMF = (patch: Partial<ManualForm>) => setManualForm((f) => ({ ...f, ...patch }));
  const setLine = (i: number, patch: Partial<ManualLine>) =>
    setManualForm((f) => { const lines = f.lines.map((l, j) => j === i ? { ...l, ...patch } : l); return { ...f, lines }; });
  const [editDraft, setEditDraft] = useState<InboundEditDraft | null>(null),
    [editError, setEditError] = useState(""),
    [editBusy, setEditBusy] = useState(false);
  const [printDraft, setPrintDraft] = useState<PrintDraft | null>(null);
  const [printSaving, setPrintSaving] = useState(false);
  const [weighBags, setWeighBags] = useState<string[]>([]);
  const [weighPkgWeights, setWeighPkgWeights] = useState<string[]>([]);
  const [weighTotalPkg, setWeighTotalPkg] = useState("");
  const [weighPrintSaving, setWeighPrintSaving] = useState(false);
  const [plant, setPlant] = useState(""),
    [date, setDate] = useState(today),
    [direction, setDirection] = useState<Direction>("inbound"),
    [queueType, setQueueType] = useState<"inbound" | "outbound" | "return">("inbound");
  const [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [passPlateSearch, setPassPlateSearch] = useState(""),
    [orderType, setOrderType] = useState("all");
  const [detail, setDetail] = useState(""),
    [qrId, setQrId] = useState(""),
    [qrImage, setQrImage] = useState("");
  const [emailId, setEmailId] = useState(""),
    [weighId, setWeighId] = useState(""),
    [reviewId, setReviewId] = useState(""),
    [notifyRecipient, setNotifyRecipient] = useState(""),
    [notifyRemarks, setNotifyRemarks] = useState("");
  const [dialog, setDialog] = useState<{
      kind: "checkin" | "hold" | "cancel_delivery";
      id: string;
    } | null>(null),
    [form, setForm] = useState({
      plate: "",
      driver: "",
      carrier: "",
      reason: "",
    });
  const [source, setSource] = useState("scale"),
    [weight, setWeight] = useState(""),
    [manualReason, setManualReason] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  type ScaleDeviceReading = { weightKg: number; unit: string; deviceId: string; receivedAt: string; plant?: string };
  const [scaleReadings, setScaleReadings] = useState<ScaleDeviceReading[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const initialized = useRef(false),
    busyRef = useRef(false);
  const weighCandidates =
    state?.visits.filter(
      (v) => v.direction === view && v.plant === plant && v.date === date,
    ) ?? [];
  const weighing =
    weighCandidates.find((v) => v.id === weighId) ??
    weighCandidates.find((v) =>
      ["first_weigh", "second_weigh"].includes(v.stage),
    ) ??
    weighCandidates[0];
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/operations", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load operations.");
      setState((current) =>
        !current || data.revision >= current.revision ? data : current,
      );
      setLoadError("");
      if (!initialized.current) {
        const visitId = new URLSearchParams(window.location.search).get(
          "visit",
        );
        const visit = data.visits.find((item: Visit) => item.id === visitId);
        setDate(visit?.date ?? today);
        if (!data.actor.isAdmin) {
          setPlant(data.actor.plant);
          if (data.actor.direction === "return") {
            setDirection("inbound");
            setQueueType("return");
          } else if (data.actor.direction !== "both") {
            setDirection(data.actor.direction as Direction);
            setQueueType(data.actor.direction as Direction);
          }
        } else if (visit) setPlant(visit.plant);
        initialized.current = true;
      }
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Unable to load operations.",
      );
    }
  }, []);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const v = query.get("view");
    if (
      [
        "queue",
        "inbound",
        "outbound",
        "approvals",
        "tracking",
        "settings",
      ].includes(v ?? "")
    )
      setView(v as View);
    if (query.get("visit")) setReviewId(query.get("visit")!);
    void refresh();
    const timer = setInterval(() => {
      if (!busyRef.current) void refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!state) return;
    if (view === "settings" && !state.actor.isAdmin) setView("queue");
    if (view === "approvals" && ["planner", "guard"].includes(state.actor.role)) setView("queue");
  }, [state, view]);
  useEffect(() => {
    if (!weighing) return;
    setWeighBags(weighing.lines.map((line, i) => weighing.printDefaults?.quantities[i] || (line.actualBags != null ? String(line.actualBags) : "")));
    setWeighPkgWeights(weighing.lines.map((_, i) => weighing.printDefaults?.packagingWeights?.[i] ?? ""));
    setWeighTotalPkg(weighing.printDefaults?.totalPackagingKg ?? "");
  }, [weighing?.id]);

  // Poll scale readings while "Connected weighbridge" is selected
  useEffect(() => {
    if (source !== "scale" || !state?.capabilities.scaleConfigured) return;
    async function poll() {
      try {
        const activePlant = plant || (state?.actor.isAdmin ? "" : (state?.actor.plant ?? ""));
        const url = activePlant ? `/api/scale-reading?plant=${encodeURIComponent(activePlant)}` : "/api/scale-reading";
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const readings: ScaleDeviceReading[] = data.readings ?? [];
        setScaleReadings(readings);
        // Auto-select if only one device; keep existing selection if still valid
        setSelectedDevice((prev) => {
          if (readings.some((r) => r.deviceId === prev)) return prev;
          return readings.length === 1 ? readings[0].deviceId : "";
        });
      } catch {}
    }
    void poll();
    const t = setInterval(poll, 3000);
    return () => clearInterval(t);
  }, [source, state?.capabilities.scaleConfigured, state?.actor.plant, plant]);
  async function run(input: Input, success: string) {
    if (!state || busyRef.current) return false;
    setBusy(true);
    busyRef.current = true;
    try {
      const target = state.visits.find((v) => v.id === input.id);
      const res = await fetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision: state.revision,
          configRevision: state.configRevision,
          version: target?.version,
          ...input,
        }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return false;
      }
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) await refresh();
        throw new Error(data.error || "Unable to save. Please try again.");
      }
      setState((current) =>
        !current || data.revision >= current.revision ? data : current,
      );
      setLoadError("");
      toast.success(success);
      return true;
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : "Unable to save. Your input has been kept.",
      );
      return false;
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  }
  const qrVisit = state?.visits.find((v) => v.id === qrId);
  const passSearch = passPlateSearch.trim().toLowerCase();
  const passVisits = state?.visits.filter((v) =>
    v.plant === plant &&
    v.date === date &&
    (!passSearch || v.plate.toLowerCase().includes(passSearch))
  ) ?? [];
  const trackingUrl =
    qrVisit && typeof window !== "undefined"
      ? window.location.origin + "/track/" + qrVisit.token
      : "";
  useEffect(() => {
    setQrImage("");
    let active = true;
    if (trackingUrl)
      QRCode.toDataURL(trackingUrl, {
        width: 360,
        margin: 4,
        errorCorrectionLevel: "M",
        color: { dark: "#143f37", light: "#ffffff" },
      })
        .then((url) => {
          if (active) setQrImage(url);
        })
        .catch(() =>
          toast.error(
            "QR code could not be generated. Use the tracking link below.",
          ),
        );
    return () => {
      active = false;
    };
  }, [trackingUrl]);
  function openCheck(v: Visit) {
    setForm({
      plate: v.plate,
      driver: v.driver,
      carrier: v.carrier,
      reason: "",
    });
    setDialog({ kind: "checkin", id: v.id });
    setDetail("");
  }
  function weigh(v: Visit) {
    setView(v.direction);
    setWeighId(v.id);
    setPlant(v.plant);
    setDate(v.date);
    setDetail("");
    setWeight("");
    setManualReason("");
  }
  const active =
    state?.visits.filter(
      (v) =>
        v.plant === plant &&
        v.date === date &&
        v.direction === direction &&
        (queueType === "return"
          ? v.lines.some((line) => line.type === "RD")
          : queueType === "inbound"
            ? !v.lines.some((line) => line.type === "RD")
            : true),
    ) ?? [];
  const shown = active
    .filter(
      (v) =>
        (filter === "all" ||
          (filter === "gate" &&
            ["waiting", "called", "held"].includes(v.stage)) ||
          (filter === "expected" && v.stage === "scheduled") ||
          (filter === "processing" &&
            ![
              "scheduled",
              "waiting",
              "called",
              "held",
              "completed",
              "rejected",
              "cancelled",
            ].includes(v.stage)) ||
          (filter === "completed" &&
            ["completed", "rejected", "cancelled"].includes(v.stage))) &&
        (queueType === "return" || orderType === "all" || v.lines.some((l) => l.type === orderType)) &&
        [
          v.plate,
          v.driver,
          v.origin,
          ticket(v),
          ...v.lines.flatMap((l) => [l.document, l.material, l.description]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase().trim()),
    )
    .sort((a, b) => a.time.localeCompare(b.time));
  const next = active.filter((v) => v.stage === "waiting").sort(
    (a, b) => (a.arrivedAt ?? "").localeCompare(b.arrivedAt ?? "") || (a.ticket ?? 0) - (b.ticket ?? 0),
  )[0] ?? null,
    called = active.find((v) => v.stage === "called");
  const waiting = active
    .filter((v) => v.stage === "waiting")
    .sort((a, b) => (a.arrivedAt ?? "").localeCompare(b.arrivedAt ?? ""));
  const selected = state?.visits.find((v) => v.id === detail);
  const reviews =
    state?.visits.filter(
      (v) =>
        v.result && !v.result.within && v.plant === plant && v.date === date,
    ) ?? [];
  const review =
    reviews.find((v) => v.id === reviewId) ??
    reviews.find((v) => v.stage === "approval") ??
    reviews[0];
  const email = state?.notifications.find((n) => n.id === emailId);
  const heading: Record<View, [string, string]> = {
    queue: [
      "Truck queue",
      "Scheduled deliveries, arrivals, and calls to the weighbridge.",
    ],
    inbound: [
      "Inbound weighing",
      "Loaded truck in. Empty truck out. Verify the delivered cargo.",
    ],
    outbound: [
      "Outbound weighing",
      "Empty truck in. Loaded truck out. Verify the dispatched cargo.",
    ],
    approvals: [
      "Weight exceptions",
      "Review variances and record an authorized delivery decision.",
    ],
    tracking: [
      "Trucker passes",
      "A QR pass for every inbound and outbound delivery.",
    ],
    settings: [
      "Configuration Settings",
      "Configure tolerance hierarchy, company process steps, and approval routing.",
    ],
  };

  return (
    <div className="app-shell">
      <Toaster theme="light" position="bottom-right" richColors />
      <header className="topbar">
        <a href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-logo" src="/sanmiguel-logo.png" alt="San Miguel Foods" />
        </a>
        <span className="topbar-divider" />
        <span className="app-name">Truck Scale</span>
        <div className="topbar-right">
          <a className="board-link" href="/board" target="_blank" rel="noreferrer">
            <Monitor size={17} /> Status board
          </a>
          {state && (
            <span className="module-label">
              <UserCircle size={17} /> {state.actor.name}  -  {state.actor.role}
              {!state.actor.isAdmin && "  -  " + state.actor.plant}
            </span>
          )}
          <button
            className="btn btn-outline"
            onClick={async () => {
              await fetch("/api/logout", { method: "POST" });
              window.location.href = "/login";
            }}
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </header>
      <Tabs
        value={view}
        onValueChange={(value) => {
          setView(value as View);
          setDetail("");
        }}
      >
        <nav className="module-navigation">
          <TabsList variant="line">
            {[
              ["queue", "Truck queue", ListOrdered],
              ["inbound", "Inbound weighing", ArrowDownToLine],
              ["outbound", "Outbound weighing", ArrowUpFromLine],
              ["approvals", "Approvals", ShieldCheck],
              ["tracking", "QR tracking", QrCode],
              ["settings", "Settings", Settings2],
            ]
              .filter(([id]) => id !== "settings" || state?.actor.isAdmin)
              .filter(([id]) => id !== "approvals" || !["planner", "guard"].includes(state?.actor.role ?? ""))
              .filter(([id]) => !["inbound", "outbound"].includes(id as string) || !["planner", "guard"].includes(state?.actor.role ?? ""))
              .filter(([id]) => id !== "tracking" || state?.actor.role !== "planner")
              .map(([id, label, Icon]) => {
              const I = Icon as typeof TruckIcon;
              return (
                <TabsTrigger key={id as string} value={id as string}>
                  <I size={16} />
                  {label as string}
                  {id === "approvals" && state && (
                    <span className="tab-count">
                      {
                        state.visits.filter((v) => v.stage === "approval")
                          .length
                      }
                    </span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </nav>
        <main className="workspace">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="red-line" />{" "}
                {view === "approvals"
                  ? "SUPERVISOR WORKSPACE"
                  : "SITE OPERATIONS"}
              </div>
              <h1>
                {heading[view][0]}
                <span className="title-dot">.</span>
              </h1>
              <p>{heading[view][1]}</p>
            </div>
            <div className="heading-actions">
              <button
                className="btn btn-outline"
                onClick={() => void refresh()}
                disabled={busy}
              >
                <RefreshCw size={16} /> Refresh
              </button>
              {view === "queue" && state &&
                (state.actor.isAdmin || state.actor.direction === "both" ||
                  state.actor.direction === queueType ||
                  (queueType === "return" && state.actor.direction === "inbound")) && (
                  <>
                    <input
                      ref={importInput}
                      type="file"
                      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      hidden
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        setImportError("");
                        try {
                          setImportRows(await parseInboundWorkbook(file));
                          setImportEntry("excel");
                        } catch (error) {
                          setImportError(error instanceof Error ? error.message : "Unable to read the Excel workbook.");
                          toast.error(error instanceof Error ? error.message : "Unable to read the Excel workbook.");
                        }
                      }}
                    />
                    {state.actor.role !== "guard" && (
                      <button className="btn btn-outline" onClick={() => importInput.current?.click()} disabled={importBusy}>
                        <Upload size={16} /> Upload {queueType === "return" ? "Return Delivery" : queueType === "outbound" ? "outbound" : "inbound"} Excel
                      </button>
                    )}
                    <button className="btn btn-outline" onClick={() => { const f = blankManualForm(); setManualForm({ ...f, docType: queueType === "outbound" ? "DO" : "PO" }); setShowManualEntry(true); }} disabled={importBusy}>
                      <Plus size={16} /> Manual entry
                    </button>
                  </>
                )}
              {view === "queue" && state?.actor.role !== "planner" && (
                <button
                  className="btn btn-primary"
                  disabled={
                    busy || !active.some((v) => v.stage === "scheduled")
                  }
                  onClick={() => {
                    const v = active.find((v) => v.stage === "scheduled");
                    if (v) openCheck(v);
                  }}
                >
                  <TruckIcon size={18} /> Check in truck
                </button>
              )}
            </div>
          </div>
          {loadError && (
            <div className="service-error" role="alert">
              {loadError}{" "}
              <button onClick={() => void refresh()}>Try again</button>
            </div>
          )}
          {!state ? (
            <div className="loading-panel">
              <Loader2 className="animate-spin" size={25} />
              <p>
                {loadError
                  ? "The saved workflow could not be loaded."
                  : "Loading the saved truck scale workflow..."}
              </p>
            </div>
          ) : (
            <>
              <div className="location-bar">
                <div className="location-controls">
                  <MapPin size={18} className="muted" />
                  <Pick
                    value={plant}
                    onChange={setPlant}
                    label="Receiving or dispatch site"
                    className="site-select"
                    disabled={!state.actor.isAdmin}
                  >
                    {state.sites.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </Pick>
                  <span className="control-divider" />
                  <label className="sr-only" htmlFor="delivery-date">Delivery date</label>
                  <input
                    id="delivery-date"
                    type="date"
                    value={date}
                    onChange={(e) => {
                      if (e.target.value) setDate(e.target.value);
                    }}
                  />
                  {date !== today && (
                    <button
                      className="text-button"
                      onClick={() => setDate(today)}
                    >
                      Today
                    </button>
                  )}
                </div>
                <span className="clock-label">
                  <CheckCheck size={15} /> Saved  -  Refreshes every 15 seconds
                </span>
              </div>
              <TabsContent value={view}>
                {view === "queue" && (
                  <>
                    <div className="direction-switch">
                      <Pick
                        value={queueType}
                        onChange={(v) => {
                          const selected = v as "inbound" | "outbound" | "return";
                          setQueueType(selected);
                          setDirection(selected === "outbound" ? "outbound" : "inbound");
                          setOrderType("all");
                        }}
                        label="Delivery queue"
                        disabled={!state.actor.isAdmin && state.actor.direction !== "both" && state.actor.direction !== "inbound"}
                      >
                        <SelectItem value="inbound" disabled={!state.actor.isAdmin && state.actor.direction !== "both" && state.actor.direction !== "inbound"}>
                          Inbound deliveries
                        </SelectItem>
                        <SelectItem value="outbound" disabled={!state.actor.isAdmin && state.actor.direction !== "both" && state.actor.direction !== "outbound"}>
                          Outbound deliveries
                        </SelectItem>
                        <SelectItem value="return" disabled={!state.actor.isAdmin && state.actor.direction !== "both" && state.actor.direction !== "inbound" && state.actor.direction !== "return"}>
                          Return Delivery
                        </SelectItem>
                      </Pick>
                      <span>
                        {queueType === "return"
                          ? "Return Delivery - inbound weighing"
                          : direction === "inbound"
                            ? "Purchase orders & stock transport orders"
                            : "Delivery orders"}
                      </span>
                    </div>
                    <section className="metrics">
                      <div className="metric">
                        <div>
                          <span>Scheduled deliveries</span>
                          <strong>{active.length}</strong>
                        </div>
                        <CalendarIcon />
                        <small>For this site, date and direction</small>
                      </div>
                      <div className="metric">
                        <div>
                          <span>Awaiting arrival</span>
                          <strong>
                            {
                              active.filter((v) => v.stage === "scheduled")
                                .length
                            }
                          </strong>
                        </div>
                        <TruckIcon />
                        <small>Not yet checked in</small>
                      </div>
                      <div className="metric metric-emphasis">
                        <div>
                          <span>Trucks at gate</span>
                          <strong>
                            {
                              active.filter((v) =>
                                ["waiting", "held", "called"].includes(v.stage),
                              ).length
                            }
                          </strong>
                        </div>
                        <ListOrdered />
                        <small>
                          {waiting.length} waiting  - {" "}
                          {active.filter((v) => v.stage === "held").length} on
                          hold
                        </small>
                      </div>
                      <div className="metric">
                        <div>
                          <span>Weight exceptions</span>
                          <strong>
                            {
                              active.filter((v) => v.stage === "approval")
                                .length
                            }
                          </strong>
                        </div>
                        <ShieldCheck />
                        <small>Awaiting supervisor decision</small>
                      </div>
                    </section>
                    <div className="operations-grid">
                      <section className="schedule-panel">
                        <div className="panel-heading">
                          <h2>Delivery schedule</h2>
                          <span className="small-description">
                            {queueType === "return"
                              ? "Return delivery"
                              : direction === "inbound"
                                ? "PO / STO"
                                : "Delivery order"}{" "}
                            references
                          </span>
                        </div>
                        <div className="table-tools">
                          <div className="search-box">
                            <Search size={17} />
                            <input
                              aria-label="Search deliveries"
                              placeholder="Truck, supplier, material or document..."
                              value={search}
                              onChange={(e) => setSearch(e.target.value)}
                            />
                          </div>
                          <Pick
                            value={filter}
                            onChange={setFilter}
                            label="Process status"
                          >
                            <SelectItem value="all">All statuses</SelectItem>
                            <SelectItem value="gate">At gate</SelectItem>
                            <SelectItem value="expected">Expected</SelectItem>
                            <SelectItem value="processing">
                              In process
                            </SelectItem>
                            <SelectItem value="completed">
                              Completed / rejected
                            </SelectItem>
                          </Pick>
                          {direction === "inbound" && queueType !== "return" && (
                            <Pick
                              value={orderType}
                              onChange={setOrderType}
                              label="Order type"
                            >
                              <SelectItem value="all">PO & STO</SelectItem>
                              <SelectItem value="PO">PO only</SelectItem>
                              <SelectItem value="STO">STO only</SelectItem>
                            </Pick>
                          )}
                        </div>
                        <Table className="delivery-table">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Scheduled</TableHead>
                              <TableHead>Truck / queue</TableHead>
                              <TableHead>
                                {direction === "inbound"
                                  ? "Supplier / sending plant"
                                  : "Destination"}
                              </TableHead>
                              <TableHead>Material / planned qty</TableHead>
                              <TableHead>Process step</TableHead>
                              <TableHead>
                                <span className="sr-only">Details</span>
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {shown.map((v) => (
                              <TableRow
                                key={v.id}
                                className={
                                  v.stage === "called" ? "called-row" : ""
                                }
                              >
                                <TableCell>
                                  <span className="mono">{v.date}</span>
                                  <span className="cell-secondary mono">{v.time}</span>
                                  <span className="cell-secondary">
                                    {v.arrivedAt
                                      ? "In " + clock(v.arrivedAt)
                                      : "Not arrived"}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <button
                                    className="plate-link"
                                    onClick={() => setDetail(v.id)}
                                  >
                                    {v.plate || "Unassigned"}
                                  </button>
                                  <span className="cell-secondary mono">
                                    {ticket(v)}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <span className="cell-primary">
                                    {v.origin}
                                  </span>
                                  <span className="cell-secondary order-reference">
                                    <span
                                      className={
                                        "doc-type " +
                                        (v.lines[0].type === "STO" ? "sto" : "")
                                      }
                                    >
                                      {v.lines[0].type}
                                    </span>
                                    <span className="mono">
                                      {v.lines[0].document}
                                    </span>
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <span className="cell-primary">
                                    {v.lines[0].description}
                                  </span>
                                  <span className="cell-secondary quantity">
                                    {kg(v.lines[0].quantity)} {v.lines[0].unit}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <Badge visit={v} />
                                </TableCell>
                                <TableCell>
                                  {v.stage === "scheduled" ? (
                                    <button
                                      className="row-check"
                                      disabled={busy}
                                      onClick={() => openCheck(v)}
                                    >
                                      Check in
                                    </button>
                                  ) : (
                                    <button
                                      className="icon-button"
                                      onClick={() => setDetail(v.id)}
                                      aria-label={"Details for " + v.plate}
                                    >
                                      <ChevronRight size={18} />
                                    </button>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        {!shown.length && (
                          <EmptyMessage text="No deliveries match this site, date and filter." />
                        )}
                        <div className="table-footer">
                          <span>{shown.length} deliveries</span>
                          <span>Philippine time (UTC+8)</span>
                        </div>
                      </section>
                      <aside className="queue-aside">
                        <section className="call-card">
                          <div className="call-card-label">
                            <span className="signal-dot" />
                            <span>
                              {called
                                ? "CALLED TO WEIGHBRIDGE"
                                : "READY TO CALL"}
                            </span>
                            <Megaphone size={18} />
                          </div>
                          {called ? (
                            <>
                              <div className="big-ticket mono">
                                {ticket(called)}
                              </div>
                              <button
                                className="called-plate"
                                onClick={() => setDetail(called.id)}
                              >
                                {called.plate}
                                <ChevronRight size={18} />
                              </button>
                              <div className="call-origin">
                                {called.direction}  -  {called.origin}
                              </div>
                              <button
                                className="btn btn-call mt-6"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    { kind: "send", id: called.id },
                                    "Truck sent to weighbridge",
                                  )
                                }
                              >
                                Send to scale <ArrowRight size={17} />
                              </button>
                              <button
                                className="call-secondary"
                                onClick={() => {
                                  setDialog({ kind: "hold", id: called.id });
                                  setForm({
                                    plate: "",
                                    driver: "",
                                    carrier: "",
                                    reason: "",
                                  });
                                }}
                              >
                                Place on hold
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="ready-icon">
                                <TruckIcon size={36} />
                              </div>
                              <h3>
                                {next
                                  ? "Next truck is ready"
                                  : "Queue is clear"}
                              </h3>
                              <p>
                                {next
                                  ? ticket(next) + "  -  " + next.plate
                                  : "Arriving trucks will appear here."}
                              </p>
                              <button
                                className="btn btn-call"
                                disabled={busy || !next}
                                onClick={() =>
                                  next &&
                                  void run(
                                    { kind: "call", id: next.id },
                                    "Next truck called",
                                  )
                                }
                              >
                                Call next truck <Megaphone size={17} />
                              </button>
                            </>
                          )}
                        </section>
                        <section className="next-panel">
                          <div className="aside-heading">
                            <h2>Up next</h2>
                            <span className="count-badge">
                              {waiting.length}
                            </span>
                          </div>
                          <p className="small-description">
                            In order of arrival  -  {direction}
                          </p>
                          <ol className="next-list">
                            {waiting.map((v, i) => (
                              <li key={v.id}>
                                <button onClick={() => setDetail(v.id)}>
                                  <span
                                    className={
                                      "queue-position " +
                                      (i === 0 ? "first" : "")
                                    }
                                  >
                                    {String(i + 1).padStart(2, "0")}
                                  </span>
                                  <span className="next-truck">
                                    <strong>{v.plate}</strong>
                                    <span>
                                      {ticket(v)}  -  {v.lines[0].description}
                                    </span>
                                  </span>
                                  <QrCode size={15} />
                                </button>
                              </li>
                            ))}
                          </ol>
                        </section>
                        <div className="source-notice">
                          <strong>One ticket per product</strong>
                          <p>
                            Inbound: loaded → unload product → weigh again.
                            <br />
                            Outbound: empty → load product → weigh again. Repeat
                            for every material on the truck.
                          </p>
                        </div>
                      </aside>
                    </div>
                  </>
                )}

                {(view === "inbound" || view === "outbound") && (
                  <div className="weighing-layout">
                    <aside className="visit-picker">
                      <h2>
                        {view === "inbound" ? "Inbound" : "Outbound"} trucks
                      </h2>
                      <p className="small-description">
                        Select a truck to continue
                      </p>
                      {weighCandidates.map((v) => (
                        <button
                          key={v.id}
                          className={
                            "visit-choice " +
                            (weighing?.id === v.id ? "chosen" : "")
                          }
                          onClick={() => {
                            setWeighId(v.id);
                            setWeight("");
                            setManualReason("");
                          }}
                        >
                          <span>
                            <strong>{v.plate || "Unassigned"}</strong>
                            <small>
                              {v.lines[0].type} {v.lines[0].document}
                            </small>
                          </span>
                          <Badge visit={v} />
                        </button>
                      ))}
                      {!weighCandidates.length && (
                        <EmptyMessage text="No deliveries for this site and date." />
                      )}
                    </aside>
                    <section className="weighing-main">
                      {weighing ? (
                        <>
                          <div className="weigh-title">
                            <div>
                              <span className="eyebrow">
                                {ticket(weighing)}  -  {weighing.lines[0].type}{" "}
                                {weighing.lines[0].document}
                              </span>
                              <h2>{weighing.plate || "Unassigned truck"}</h2>
                              <p>
                                {weighing.origin}  - {" "}
                                {weighing.lines[0].description}
                              </p>
                            </div>
                            <button
                              className="btn btn-outline"
                              onClick={() => setQrId(weighing.id)}
                            >
                              <QrCode size={17} /> Trucker pass
                            </button>
                          </div>
                          <ProcessSteps state={state} visit={weighing} />
                          <div className="weigh-data-grid">
                            <div>
                              <span>Total order reference weight</span>
                              <strong>
                                {kg(weighing.expectedKg)} <small>kg</small>
                              </strong>
                              <p>
                                {weighing.productTickets.length} product ticket
                                {weighing.productTickets.length === 1 ? "" : "s"}
                              </p>
                            </div>
                            <div>
                              <span>Initial truck weight</span>
                              <strong>
                                {kg(weighing.readings[0]?.kg)}{" "}
                                <small>kg</small>
                              </strong>
                              <p>
                                {view === "inbound"
                                  ? "Loaded before unloading"
                                  : "Empty before loading"}
                              </p>
                            </div>
                            <div>
                              <span>Latest truck weight</span>
                              <strong>
                                {kg(weighing.readings.at(-1)?.kg)}{" "}
                                <small>kg</small>
                              </strong>
                              <p>
                                {weighing.productTickets.filter((item) => item.result).length}{" "}
                                material ticket
                                {weighing.productTickets.filter((item) => item.result).length === 1
                                  ? ""
                                  : "s"}{" "}
                                completed
                              </p>
                            </div>
                          </div>
                          {weighing.grossWeightCheck && (
                            <section className="weight-result" style={{ marginTop: 12 }}>
                              <div className="result-header">
                                <h3>Gross weight comparison</h3>
                              </div>
                              <div className="result-numbers">
                                <div>
                                  <span>Expected gross</span>
                                  <strong>{kg(weighing.grossWeightCheck.expected)} <small>kg</small></strong>
                                </div>
                                <div>
                                  <span>Actual gross</span>
                                  <strong>{kg(weighing.grossWeightCheck.actual)} <small>kg</small></strong>
                                </div>
                                <div>
                                  <span>Variance</span>
                                  <strong>
                                    {weighing.grossWeightCheck.variance > 0 ? "+" : ""}
                                    {kg(weighing.grossWeightCheck.variance)} <small>kg</small>
                                  </strong>
                                  <em>
                                    {weighing.grossWeightCheck.percent > 0 ? "+" : ""}
                                    {weighing.grossWeightCheck.percent.toFixed(2)}%
                                  </em>
                                </div>
                              </div>
                            </section>
                          )}
                          <ProductTicketList visit={weighing} state={state} draft={{ quantities: weighBags, packagingWeights: weighPkgWeights, totalPackagingKg: weighTotalPkg }} />
                          {weighing.lines.length > 0 && (
                            <section className="capture-panel">
                              <div className="scale-display">
                                <div>
                                  <span className="eyebrow">BAGS &amp; PACKAGING</span>
                                  <h3>Actual bags and packaging weight</h3>
                                </div>
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                <strong style={{ fontSize: ".8rem", color: "#7a9080", fontWeight: 600, marginBottom: 2 }}>Actual bags / sacks received per product</strong>
                                {weighing.lines.map((line, i) => (
                                  <div key={line.document + "|" + line.item} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                    <span style={{ flex: 1, fontSize: ".9rem", color: "#304c53" }}>{line.description || line.material || `Line ${i + 1}`}</span>
                                    {line.expectedBags != null && (
                                      <span style={{ fontSize: ".8rem", color: "#7a9080", whiteSpace: "nowrap" }}>
                                        Exp: <strong style={{ color: "#304c53" }}>{line.expectedBags.toLocaleString()}</strong>
                                      </span>
                                    )}
                                    <input
                                      style={{ width: 110, textAlign: "right", border: "1px solid #d6dfe1", borderRadius: 5, padding: "6px 10px", fontSize: ".9rem", color: "#304c53", background: "white" }}
                                      maxLength={20}
                                      placeholder="Actual"
                                      value={weighBags[i] ?? ""}
                                      onChange={e => { const q = [...weighBags]; q[i] = e.target.value; setWeighBags(q); }}
                                    />
                                  </div>
                                ))}
                                <strong style={{ fontSize: ".8rem", color: "#7a9080", fontWeight: 600, marginTop: 8, marginBottom: 2 }}>Packaging weight override (kg/unit)</strong>
                                {weighing.lines.map((line, i) => {
                                  const catalogKg = state?.materialCatalog?.find(m => m.code.toUpperCase() === line.material.toUpperCase())?.packagingWeight;
                                  return (
                                    <div key={line.document + "|" + line.item + "|pkg"} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                      <span style={{ flex: 1, fontSize: ".9rem", color: "#304c53" }}>{line.description || line.material || `Line ${i + 1}`}</span>
                                      <input
                                        style={{ width: 130, textAlign: "right", border: "1px solid #d6dfe1", borderRadius: 5, padding: "6px 10px", fontSize: ".9rem", color: "#304c53", background: "white" }}
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        placeholder={catalogKg !== undefined ? `${catalogKg} kg/unit` : "—"}
                                        value={weighPkgWeights[i] ?? ""}
                                        onChange={e => { const w = [...weighPkgWeights]; w[i] = e.target.value; setWeighPkgWeights(w); }}
                                      />
                                    </div>
                                  );
                                })}
                                {weighing.productTickets.length === 1 && (
                                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
                                    <span style={{ flex: 1, fontSize: ".9rem", color: "#304c53" }}>
                                      <strong>Total packaging weight (kg)</strong>
                                      <small style={{ display: "block", color: "#7a9080" }}>For assorted loads. When filled, it replaces bags × packaging weight: net of packaging = net − this value.</small>
                                    </span>
                                    <input
                                      style={{ width: 130, textAlign: "right", border: "1px solid #d6dfe1", borderRadius: 5, padding: "6px 10px", fontSize: ".9rem", color: "#304c53", background: "white" }}
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="kg"
                                      value={weighTotalPkg}
                                      onChange={e => setWeighTotalPkg(e.target.value)}
                                    />
                                  </div>
                                )}
                              </div>
                              <button
                                className="btn btn-outline"
                                disabled={weighPrintSaving}
                                onClick={async () => {
                                  if (!state) return;
                                  setWeighPrintSaving(true);
                                  try {
                                    await fetch("/api/operations", {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        version: weighing.version,
                                        kind: "save_print_draft",
                                        id: weighing.id,
                                        drNo: weighing.printDefaults?.drNo ?? "",
                                        invoice: weighing.printDefaults?.invoice ?? "",
                                        quantities: weighBags,
                                        packagingWeights: weighPkgWeights,
                                        totalPackagingKg: weighing.productTickets.length === 1 ? weighTotalPkg : "",
                                      }),
                                    });
                                    await refresh();
                                  } finally {
                                    setWeighPrintSaving(false);
                                  }
                                }}
                              >
                                {weighPrintSaving ? "Saving…" : "Save bags & packaging"}
                              </button>
                            </section>
                          )}
                          {["first_weigh", "second_weigh"].includes(
                            weighing.stage,
                          ) && (
                            <section className="capture-panel">
                              <div className="scale-display">
                                <div>
                                  <span className="eyebrow">
                                    {weighing.stage === "first_weigh"
                                      ? "INITIAL TRUCK WEIGHT"
                                      : "PRODUCT TICKET " +
                                        (weighing.activeTicket + 1) +
                                        " OF " +
                                        weighing.productTickets.length}
                                  </span>
                                  <h3>
                                    {weighing.stage === "first_weigh"
                                      ? "Capture " +
                                        (weighing.direction === "inbound"
                                          ? "loaded"
                                          : "empty") +
                                        " truck weight"
                                      : "Weigh after " +
                                        (weighing.direction === "inbound"
                                          ? "unloading "
                                          : "loading ") +
                                        weighing.productTickets[
                                          weighing.activeTicket
                                        ].line.description}
                                  </h3>
                                  <p>
                                    Keep the truck stationary and fully on the
                                    weighbridge.
                                  </p>
                                </div>
                                <Scale size={45} strokeWidth={1.3} />
                              </div>
                              <div className="capture-form">
                                <label>
                                  Capture method
                                  <Pick
                                    value={source}
                                    onChange={setSource}
                                    label="Weight capture method"
                                    className="full-width"
                                  >
                                    {state.actor.isAdmin && (
                                      <SelectItem value="manual">
                                        Manual weight entry
                                      </SelectItem>
                                    )}
                                    <SelectItem
                                      value="scale"
                                      disabled={
                                        !state.capabilities.scaleConfigured
                                      }
                                    >
                                      Connected weighbridge
                                      {!state.capabilities.scaleConfigured
                                        ? "  -  not connected"
                                        : ""}
                                    </SelectItem>
                                  </Pick>
                                </label>
                                {source === "manual" && (
                                  <>
                                    <label>
                                      Scale weight (kg)
                                      <input
                                        aria-label="Scale weight in kilograms"
                                        type="number"
                                        min="0.01"
                                        max="200000"
                                        step="0.01"
                                        value={weight}
                                        onChange={(e) =>
                                          setWeight(e.target.value)
                                        }
                                        placeholder="Enter displayed scale weight"
                                      />
                                    </label>
                                    <label>
                                      Manual entry reason
                                      <input
                                        value={manualReason}
                                        onChange={(e) =>
                                          setManualReason(e.target.value)
                                        }
                                        maxLength={1000}
                                        placeholder="e.g. Scale interface unavailable; read from display"
                                      />
                                    </label>
                                  </>
                                )}
                                {source === "scale" && (
                                  <div className="scale-device-list">
                                    {scaleReadings.length === 0 ? (
                                      <p className="capture-note">Waiting for weighbridge reading…</p>
                                    ) : (
                                      scaleReadings.map((r) => (
                                        <label
                                          key={(r.plant ?? "") + "-" + r.deviceId}
                                          className={`scale-device-option${selectedDevice === r.deviceId ? " selected" : ""}`}
                                          style={{ display: "flex", alignItems: "center", gap: "10px" }}
                                        >
                                          <input
                                            type="radio"
                                            name="scaleDevice"
                                            value={r.deviceId}
                                            checked={selectedDevice === r.deviceId}
                                            onChange={() => setSelectedDevice(r.deviceId)}
                                          />
                                          <span className="device-id">{r.deviceId}</span>
                                          <span className="device-weight" style={{ marginLeft: "auto" }}>
                                            {r.weightKg.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg
                                          </span>
                                          <span className="device-age">
                                            {`${Math.round((Date.now() - Date.parse(r.receivedAt)) / 1000)}s ago`}
                                          </span>
                                        </label>
                                      ))
                                    )}
                                  </div>
                                )}
                                <button
                                  className="btn btn-primary"
                                  disabled={
                                    busy ||
                                    (source === "manual" &&
                                      (!weight || !manualReason.trim())) ||
                                    (source === "scale" && !selectedDevice)
                                  }
                                  onClick={async () => {
                                    if (
                                      await run(
                                        {
                                          kind: "capture",
                                          id: weighing.id,
                                          source,
                                          ...(weighing.stage === "second_weigh"
                                            ? { quantities: weighBags, packagingWeights: weighPkgWeights, ...(weighing.productTickets.length === 1 ? { totalPackagingKg: weighTotalPkg } : {}) }
                                            : {}),
                                          ...(source === "manual"
                                            ? {
                                                weightKg: Number(weight),
                                                reason: manualReason,
                                              }
                                            : source === "scale" && selectedDevice
                                            ? { deviceId: selectedDevice }
                                            : {}),
                                        },
                                        "Weight captured and saved",
                                      )
                                    ) {
                                      setWeight("");
                                      setManualReason("");
                                    }
                                  }}
                                >
                                  <Scale size={18} />{" "}
                                  {busy ? "Saving..." : "Capture weight"}
                                </button>
                                <p className="capture-note">
                                  {source === "manual"
                                    ? "The entered value, reason, time and signed-in operator are recorded."
                                    : "Only a stable, recent reading from the configured scale gateway will be accepted."}
                                </p>
                              </div>
                            </section>
                          )}
                          {weighing.stage === "handling" && (
                            <section className="next-action-panel">
                              <Package size={30} />
                              <div>
                                <h3>
                                  {view === "inbound" ? "Unload" : "Load"}{" "}
                                  product {weighing.activeTicket + 1} of{" "}
                                  {weighing.productTickets.length}:{" "}
                                  {
                                    weighing.productTickets[
                                      weighing.activeTicket
                                    ].line.description
                                  }
                                </h3>
                                <p>
                                  {view === "inbound"
                                    ? "Unload only this product, then return the truck to the scale. The weight difference becomes this material’s ticket quantity."
                                    : "Load only this product, then return the truck to the scale. The weight increase becomes this material’s ticket quantity."}
                                </p>
                                <button
                                  className="btn btn-primary"
                                  disabled={busy}
                                  onClick={() =>
                                    void run(
                                      {
                                        kind: "handling_done",
                                        id: weighing.id,
                                      },
                                      "Truck ready for product ticket weighing",
                                    )
                                  }
                                >
                                  {view === "inbound"
                                    ? "Confirm this product is unloaded"
                                    : "Confirm this product is loaded"}{" "}
                                  <ArrowRight size={17} />
                                </button>
                              </div>
                            </section>
                          )}
                          <WeightResult visit={weighing} state={state} draft={{ quantities: weighBags, packagingWeights: weighPkgWeights, totalPackagingKg: weighTotalPkg }} />
                          {weighing.stage === "approval" && (
                            <div className="workflow-callout">
                              <ShieldCheck size={22} />
                              <div>
                                <strong>
                                  Release is blocked until supervisor approval.
                                </strong>
                                <p>
                                  {view === "inbound"
                                    ? "For inbound deliveries, each product net weight is confirmed as it is unloaded. Rejection requires site instructions for the goods and truck."
                                    : "The truck must not leave with an unresolved weight exception."}
                                </p>
                                <button
                                  className="text-button"
                                  onClick={() => {
                                    setReviewId(weighing.id);
                                    setView("approvals");
                                  }}
                                >
                                  Review exception
                                </button>
                              </div>
                            </div>
                          )}
                          {weighing.stage === "cleared" && (
                            <button
                              className="btn btn-primary"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  { kind: "complete", id: weighing.id },
                                  "Gate exit recorded",
                                )
                              }
                            >
                              <CheckCheck size={18} /> Record gate exit
                            </button>
                          )}
                          {["cleared", "completed", "rejected"].includes(weighing.stage) && weighing.result && (
                            <button
                              className="btn btn-outline"
                              onClick={() => setPrintDraft({
                                visitId: weighing.id,
                                drNo: weighing.printDefaults?.drNo ?? "",
                                invoice: weighing.printDefaults?.invoice ?? "",
                                quantities: weighing.lines.map((_, i) => weighing.printDefaults?.quantities[i] ?? ""),
                                packagingWeights: weighing.lines.map((_, i) => weighing.printDefaults?.packagingWeights?.[i] ?? ""),
                                totalPackagingKg: weighing.printDefaults?.totalPackagingKg ?? "",
                              })}
                            >
                              <Printer size={18} /> Print Entry/Exit Pass
                            </button>
                          )}
                          {["scheduled", "waiting", "called", "held"].includes(
                            weighing.stage,
                          ) && (
                            <div className="workflow-callout">
                              <ListOrdered size={22} />
                              <div>
                                <strong>{stageLabel(weighing)}</strong>
                                <p>
                                  Complete the gate queue steps before weighing
                                  this truck.
                                </p>
                                <button
                                  className="text-button"
                                  onClick={() => {
                                    setDirection(weighing.direction);
                                    setView("queue");
                                    setDetail(weighing.id);
                                  }}
                                >
                                  Open gate details
                                </button>
                              </div>
                            </div>
                          )}
                          <ReadingHistory visit={weighing} />
                        </>
                      ) : (
                        <EmptyMessage text="Select a site and date with scheduled deliveries." />
                      )}
                    </section>
                  </div>
                )}

                {view === "approvals" && (
                  <div className="approval-layout">
                    <aside className="visit-picker">
                      <h2>Delivery exceptions</h2>
                      <p className="small-description">
                        Inbound and outbound  - {" "}
                        {reviews.filter((v) => v.stage === "approval").length}{" "}
                        awaiting decision
                      </p>
                      {reviews.map((v) => (
                        <button
                          key={v.id}
                          className={
                            "visit-choice " +
                            (review?.id === v.id ? "chosen" : "")
                          }
                          onClick={() => {
                            setReviewId(v.id);
                            setDecisionReason("");
                          }}
                        >
                          <span>
                            <strong>{v.plate}</strong>
                            <small>
                              {v.direction}  -  {v.lines[0].document}
                            </small>
                            <em>
                              {kg(v.result!.variance)} kg  - {" "}
                              {v.result!.percent.toFixed(2)}%
                            </em>
                          </span>
                          <Badge visit={v} />
                        </button>
                      ))}
                      {!reviews.length && (
                        <EmptyMessage text="No weight exceptions for this site and date." />
                      )}
                    </aside>
                    <section className="weighing-main">
                      {review ? (
                        <>
                          <div className="weigh-title">
                            <div>
                              <span className="eyebrow">
                                {review.direction.toUpperCase()}  - {" "}
                                {review.lines[0].type}{" "}
                                {review.lines[0].document}
                              </span>
                              <h2>{review.plate}</h2>
                              <p>{review.origin}</p>
                            </div>
                            <button
                              className="btn btn-outline"
                              onClick={() => setDetail(review.id)}
                            >
                              <FileText size={17} /> History
                            </button>
                          </div>
                          <ProductTicketList visit={review} state={state} />
                          <WeightResult visit={review} state={state} />
                          {review.stage === "rejected" && canOperate(state.actor, review) && (
                            <section className="decision-panel">
                              <div className="aside-heading">
                                <h3><RefreshCw size={19} /> Re-scale</h3>
                              </div>
                              <p className="small-description">
                                Send the truck back to the weighbridge to repeat the product weighing. The initial truck weight is kept; the product weighing readings and the rejection decision will be cleared.
                              </p>
                              <button
                                className="btn btn-outline"
                                disabled={busy}
                                onClick={() =>
                                  run(
                                    { kind: "rescale", id: review.id },
                                    "Sent back to weighbridge for re-scaling",
                                  )
                                }
                              >
                                <RefreshCw size={17} /> Re-scale this delivery
                              </button>
                            </section>
                          )}
                          {review.stage === "approval" && (
                            <section className="decision-panel">
                              <div className="aside-heading">
                                <h3>
                                  <ShieldCheck size={21} /> Supervisor decision
                                </h3>
                                <span className="small-description">
                                  {canApprove(state.actor, review)
                                    ? "Authorized: " + state.actor.name
                                    : "Supervisor access required"}
                                </span>
                              </div>
                              <label htmlFor="decision-reason">
                                Reason for approval or rejection
                              </label>
                              <textarea
                                id="decision-reason"
                                value={decisionReason}
                                onChange={(e) =>
                                  setDecisionReason(e.target.value)
                                }
                                maxLength={1000}
                                placeholder="Record your assessment and instructions for the site team."
                                disabled={
                                  !canApprove(state.actor, review)
                                }
                              />
                              <div className="decision-buttons">
                                <button
                                  className="btn btn-reject"
                                  disabled={
                                    busy ||
                                    !decisionReason.trim() ||
                                    !canApprove(state.actor, review)
                                  }
                                  onClick={async () => {
                                    if (
                                      await run(
                                        {
                                          kind: "reject",
                                          id: review.id,
                                          reason: decisionReason,
                                        },
                                        "Delivery rejected",
                                      )
                                    )
                                      setDecisionReason("");
                                  }}
                                >
                                  <X size={18} /> Reject delivery
                                </button>
                                <button
                                  className="btn btn-green"
                                  disabled={
                                    busy ||
                                    !decisionReason.trim() ||
                                    !canApprove(state.actor, review)
                                  }
                                  onClick={async () => {
                                    if (
                                      await run(
                                        {
                                          kind: "approve",
                                          id: review.id,
                                          reason: decisionReason,
                                        },
                                        "Delivery approved",
                                      )
                                    )
                                      setDecisionReason("");
                                  }}
                                >
                                  <Check size={18} /> Approve delivery
                                </button>
                              </div>
                              <p className="capture-note">
                                The decision, reason, supervisor and time are
                                saved. Approval clears this weight exception; it
                                does not post goods receipt or goods issue to
                                SAP.
                              </p>
                            </section>
                          )}
                          <section className="email-panel">
                            <h3>
                              <Mail size={20} /> Supervisor email notifications
                            </h3>
                            {state.notifications
                              .filter((n) => n.visitId === review.id)
                              .map((n) => (
                                <div className="email-row" key={n.id}>
                                  <div>
                                    <strong>
                                      {n.status === "sent"
                                        ? "Accepted by email gateway"
                                        : n.status === "not_configured"
                                          ? "Email not sent  -  connection required"
                                          : n.status.replaceAll("_", " ")}
                                    </strong>
                                    <p>
                                      {n.to.length
                                        ? n.to.join(", ")
                                        : "No assigned supervisors"}
                                    </p>
                                    <small>{n.detail}</small>
                                  </div>
                                  <button
                                    className="btn btn-outline"
                                    onClick={() => setEmailId(n.id)}
                                  >
                                    Preview
                                  </button>
                                </div>
                              ))}
                          </section>
                        </>
                      ) : (
                        <EmptyMessage text="No delivery exceptions need review." />
                      )}
                    </section>
                  </div>
                )}

                {view === "tracking" && (
                  <>
                    <div className="tracking-banner">
                      <QrCode size={27} />
                      <div>
                        <h2>One pass. Every process step.</h2>
                        <p>
                          Truckers scan the QR code with their phone to see
                          their queue position, weighing, loading or unloading,
                          approval, and exit status.
                        </p>
                        <small>
                          Anyone holding the pass can view this truck’s process
                          status. Passes expire after seven days and can be
                          renewed by the gate team.
                        </small>
                      </div>
                    </div>
                    <div className="table-tools pass-tools">
                      <label className="search-box">
                        <Search size={17} />
                        <input
                          aria-label="Filter passes by plate number"
                          placeholder="Filter by plate number"
                          value={passPlateSearch}
                          onChange={(event) => setPassPlateSearch(event.target.value)}
                        />
                      </label>
                      <span className="small-description">
                        {passVisits.length} {passVisits.length === 1 ? "pass" : "passes"}
                      </span>
                    </div>
                    {passVisits.length ? (
                    <div className="pass-grid">
                      {passVisits.map((v) => (
                          <article className="pass-card" key={v.id}>
                            <div className="aside-heading">
                              <span className="direction-tag">
                                {v.direction}
                              </span>
                              <Badge visit={v} />
                            </div>
                            <h3>{v.plate || "Truck not assigned"}</h3>
                            <p className="mono">{ticket(v)}</p>
                            <span>
                              {v.lines[0].type} {v.lines[0].document}  -  {v.time}
                            </span>
                            <button
                              className="btn btn-outline full-width"
                              onClick={() => setQrId(v.id)}
                            >
                              <QrCode size={17} /> Open QR pass
                            </button>
                            {["cleared", "completed"].includes(v.stage) && v.result && (
                              <button
                                className="btn btn-outline full-width"
                                onClick={() => setPrintDraft({
                                  visitId: v.id,
                                  drNo: v.printDefaults?.drNo ?? "",
                                  invoice: v.printDefaults?.invoice ?? "",
                                  quantities: v.lines.map((_, i) => v.printDefaults?.quantities[i] ?? ""),
                                  packagingWeights: v.lines.map((_, i) => v.printDefaults?.packagingWeights?.[i] ?? ""),
                                  totalPackagingKg: v.printDefaults?.totalPackagingKg ?? "",
                                })}
                              >
                                <Printer size={17} /> Print Entry/Exit Pass
                              </button>
                            )}
                          </article>
                        ))}
                    </div>
                    ) : (
                      <EmptyMessage
                        text={passSearch ? "No passes match that plate number." : "No passes for this site and date."}
                      />
                    )}
                  </>
                )}
                {view === "settings" && (
                  <SettingsPanel
                    state={state}
                    plant={plant}
                    busy={busy}
                    run={run}
                  />
                )}
              </TabsContent>
            </>
          )}
          <footer className="workspace-footer">
            <span>
              <Factory size={14} /> San Miguel Foods / Truck Scale
            </span>
            <span>
              Net cargo = loaded truck - empty truck  -  All comparisons in kg
            </span>
            <span>Powered by DeloitteAutomate</span>
          </footer>
        </main>
      </Tabs>

      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setDetail("");
        }}
      >
        <SheetContent className="truck-sheet">
          {selected && (
            <>
              <SheetHeader>
                <div className="eyebrow">
                  {selected.direction.toUpperCase()} DELIVERY{" "}
                  <span>{selected.id}</span>
                </div>
                <SheetTitle>
                  {selected.plate || "Truck to be assigned"}
                </SheetTitle>
                <SheetDescription>{selected.origin}</SheetDescription>
                <div className="sheet-status">
                  <span className="detail-ticket mono">{ticket(selected)}</span>
                  <Badge visit={selected} />
                </div>
              </SheetHeader>
              <div className="sheet-body">
                <dl className="detail-grid">
                  <div>
                    <dt>Scheduled</dt>
                    <dd>
                      {selected.date}  -  {selected.time}
                    </dd>
                  </div>
                  <div>
                    <dt>Driver</dt>
                    <dd>{selected.driver || "Not assigned"}</dd>
                  </div>
                  <div>
                    <dt>Haulier</dt>
                    <dd>{selected.carrier}</dd>
                  </div>
                  <div>
                    <dt>Expected net cargo</dt>
                    <dd>{kg(selected.expectedKg)} kg</dd>
                  </div>
                </dl>
                {selected.lines.map((l) => (
                  <div className="detail-order" key={l.document + l.item}>
                    <div>
                      <span className="doc-type">{l.type}</span>
                      <strong className="mono">{l.document}</strong>
                      <span>Item {l.item}</span>
                    </div>
                    <h4>{l.description}</h4>
                    <p>
                      {l.material}  -  {kg(l.quantity)} {l.unit}
                    </p>
                  </div>
                ))}
                {selected.holdReason && (
                  <div className="hold-notice">
                    <Pause size={17} />
                    {selected.holdReason}
                  </div>
                )}
                {state && <ProductTicketList visit={selected} state={state} />}
                {state && <WeightResult visit={selected} state={state} />}
                <h3 className="history-heading">Process history</h3>
                <ol className="history-list">
                  {selected.events.map((e, i) => (
                    <li key={i}>
                      <time>{clock(e.at)}</time>
                      <span>
                        {e.text.replace(/(?:\u00c2)?\u00b7/g, " - ")}
                        <small>{e.by}</small>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="sheet-actions">
                {selected.stage === "scheduled" && (
                  <button
                    className="btn btn-primary"
                    onClick={() => openCheck(selected)}
                  >
                    Check in truck
                  </button>
                )}
                {selected.stage === "scheduled" && (
                  <button
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => {
                      setDialog({ kind: "cancel_delivery", id: selected.id });
                      setForm({ plate: "", driver: "", carrier: "", reason: "" });
                      setDetail("");
                    }}
                  >
                    Reject delivery
                  </button>
                )}
                {selected.stage === "cancelled" && (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() =>
                      void run({ kind: "reinstate", id: selected.id }, "Delivery reinstated; it can be checked in")
                    }
                  >
                    Check in back
                  </button>
                )}
                {state && (
                  <button className="btn btn-outline" onClick={() => {
                    setEditError("");
                    setEditDraft({
                      id: selected.id,
                      direction: selected.direction,
                      date: selected.date,
                      time: selected.time,
                      supplier: selected.origin,
                      plate: selected.plate,
                      truckType: selected.truckType ?? "",
                      hauler: selected.carrier ?? "",
                      driver: selected.driver,
                      driverId: selected.driverId ?? "",
                      helperName: selected.helperName ?? "",
                      helperId: selected.helperId ?? "",
                      contact: selected.contact ?? "",
                      lines: selected.lines.map((line) => ({ ...line })),
                    });
                    setDetail("");
                  }}>Edit delivery</button>
                )}
                {state?.actor.isAdmin && selected.stage === "scheduled" && (
                  <>
                    <button className="btn btn-outline" disabled={editBusy} onClick={async () => {
                      if (!window.confirm(`Remove scheduled ${selected.direction} delivery ${selected.lines[0]?.document}? This cannot be undone.`)) return;
                      setEditBusy(true);
                      try {
                        const response = await fetch("/api/inbound-schedule", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ kind: "delete", id: selected.id, version: selected.version }),
                        });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || "Unable to remove the delivery.");
                        setDetail("");
                        toast.success("Scheduled delivery removed.");
                        await refresh();
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "Unable to remove the delivery.");
                      } finally {
                        setEditBusy(false);
                      }
                    }}>Remove scheduled delivery</button>
                  </>
                )}
                {selected.stage === "called" && (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        { kind: "send", id: selected.id },
                        "Truck sent to scale",
                      )
                    }
                  >
                    Send to scale
                  </button>
                )}
                {["waiting", "called"].includes(selected.stage) && (
                  <button
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => {
                      setDialog({ kind: "hold", id: selected.id });
                      setForm({
                        plate: "",
                        driver: "",
                        carrier: "",
                        reason: "",
                      });
                      setDetail("");
                    }}
                  >
                    Place on hold
                  </button>
                )}
                {selected.stage === "held" && (
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        { kind: "resume", id: selected.id },
                        "Truck returned to queue",
                      )
                    }
                  >
                    Return to queue
                  </button>
                )}
                {[
                  "first_weigh",
                  "second_weigh",
                  "handling",
                  "cleared",
                ].includes(selected.stage) && state?.actor.role !== "guard" && (
                  <button
                    className="btn btn-primary"
                    onClick={() => weigh(selected)}
                  >
                    <Scale size={17} /> Open weighing screen
                  </button>
                )}
                {selected.stage === "approval" && (
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setReviewId(selected.id);
                      setView("approvals");
                      setDetail("");
                    }}
                  >
                    Review variance
                  </button>
                )}
                <button
                  className="btn btn-outline"
                  onClick={() => {
                    setQrId(selected.id);
                    setDetail("");
                  }}
                >
                  <QrCode size={17} /> Trucker QR pass
                </button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog
        open={!!editDraft}
        onOpenChange={(open) => {
          if (!open && !editBusy) { setEditDraft(null); setEditError(""); }
        }}
      >
        <DialogContent className="checkin-dialog">
          <DialogHeader>
            <DialogTitle>Edit {editDraft?.direction === "outbound" ? "outbound" : "inbound"} delivery</DialogTitle>
            <DialogDescription>Correct delivery details or product rows.</DialogDescription>
          </DialogHeader>
          {editDraft && (
            <div className="checkin-form">
              {editError && <p className="form-error">{editError}</p>}
              <div className="form-grid">
                <label>Date<input type="date" value={editDraft.date} onChange={(event) => setEditDraft({ ...editDraft, date: event.target.value })} /></label>
                <label>Time<input type="time" value={editDraft.time} onChange={(event) => setEditDraft({ ...editDraft, time: event.target.value })} /></label>
                <label>{editDraft.direction === "outbound" ? "Customer" : "Supplier"}<input maxLength={150} value={editDraft.supplier} onChange={(event) => setEditDraft({ ...editDraft, supplier: event.target.value })} /></label>
                <label>Truck plate<input maxLength={20} value={editDraft.plate} onChange={(event) => setEditDraft({ ...editDraft, plate: event.target.value.toUpperCase() })} /></label>
                <label>Truck type<input maxLength={50} value={editDraft.truckType} onChange={(event) => setEditDraft({ ...editDraft, truckType: event.target.value })} /></label>
                <label>Hauler<input maxLength={150} value={editDraft.hauler} onChange={(event) => setEditDraft({ ...editDraft, hauler: event.target.value })} /></label>
                <label>Driver name<input maxLength={100} value={editDraft.driver} onChange={(event) => setEditDraft({ ...editDraft, driver: event.target.value })} /></label>
                <label>Driver ID<input maxLength={50} value={editDraft.driverId} onChange={(event) => setEditDraft({ ...editDraft, driverId: event.target.value })} /></label>
                <label>Helper name<input maxLength={100} value={editDraft.helperName} onChange={(event) => setEditDraft({ ...editDraft, helperName: event.target.value })} /></label>
                <label>Helper ID<input maxLength={50} value={editDraft.helperId} onChange={(event) => setEditDraft({ ...editDraft, helperId: event.target.value })} /></label>
                <label>Contact #<input maxLength={30} value={editDraft.contact} onChange={(event) => setEditDraft({ ...editDraft, contact: event.target.value })} /></label>
              </div>
              <h3>Products</h3>
              {editDraft.lines.map((line, index) => (
                <div className="form-grid" key={index}>
                  <label>Type<Pick value={line.type} onChange={(value) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, type: value as VisitLine["type"] } : item) })} label={`Product ${index + 1} document type`}>{editDraft.direction === "outbound" ? <><SelectItem value="DO">DO – Delivery Order</SelectItem><SelectItem value="SH">SH – Shipment</SelectItem><SelectItem value="RS">RS – Reservation</SelectItem><SelectItem value="SO">SO – Sales Order</SelectItem><SelectItem value="DD">DD – Direct Delivery</SelectItem></> : editDraft.direction === "inbound" && editDraft.lines.some(l => l.type === "RD") ? <><SelectItem value="RD">RD – Return Delivery</SelectItem><SelectItem value="SH">SH – Shipment</SelectItem></> : <><SelectItem value="PO">PO – Purchase Order</SelectItem><SelectItem value="STO">STO – Stock Transfer Order</SelectItem><SelectItem value="DO">DO – Delivery Order</SelectItem><SelectItem value="SH">SH – Shipment</SelectItem><SelectItem value="RS">RS – Reservation</SelectItem><SelectItem value="SO">SO – Sales Order</SelectItem><SelectItem value="DD">DD – Direct Delivery</SelectItem></>}</Pick></label>
                  <label>Document<input maxLength={60} value={line.document} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, document: event.target.value } : item) })} /></label>
                  <label>Item<input maxLength={20} value={line.item} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, item: event.target.value } : item) })} /></label>
                  <label>Product code{editDraft.direction === "outbound" ? " (optional)" : ""}<input maxLength={80} value={line.material} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, material: event.target.value } : item) })} /></label>
                  <label>Product{editDraft.direction === "outbound" ? " (optional)" : ""}<input maxLength={150} value={line.description} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, description: event.target.value } : item) })} /></label>
                  <label>Expected net cargo (kg)<input type="number" min="0.01" max="200000" step="0.01" value={line.quantity} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item) })} /></label>
                  <label>Material type (optional)<Pick value={line.materialType ?? ""} onChange={(value) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, materialType: value ? value as "RM" | "FG" : undefined } : item) })} label={`Product ${index + 1} material type`}><SelectItem value="">— not specified —</SelectItem><SelectItem value="RM">RM – Raw Material</SelectItem><SelectItem value="FG">FG – Finished Goods</SelectItem></Pick></label>
                  <label>Expected bags qty (optional)<input type="number" min="1" step="1" placeholder="e.g. 100" value={line.expectedBags ?? ""} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, expectedBags: event.target.value ? Math.round(Number(event.target.value)) || undefined : undefined } : item) })} /></label>
                  <label>Actual bags received (optional)<input type="number" min="0" step="1" placeholder="e.g. 100" value={line.actualBags ?? ""} onChange={(event) => setEditDraft({ ...editDraft, lines: editDraft.lines.map((item, i) => i === index ? { ...item, actualBags: event.target.value ? Math.round(Number(event.target.value)) || undefined : undefined } : item) })} /></label>
                  <button className="text-button" type="button" disabled={editDraft.lines.length <= 1} onClick={() => setEditDraft({ ...editDraft, lines: editDraft.lines.filter((_, i) => i !== index) })}>Remove product row</button>
                </div>
              ))}
              <button className="text-button" type="button" onClick={() => setEditDraft({ ...editDraft, lines: [...editDraft.lines, { type: editDraft.direction === "outbound" ? "DO" : "PO", document: editDraft.lines[0]?.document ?? "", item: String(editDraft.lines.length + 1).padStart(5, "0"), material: "", description: "", quantity: 1, unit: "KG" }] })}>Add product row</button>
              <div className="form-actions">
                <button className="btn btn-outline" disabled={editBusy} onClick={() => setEditDraft(null)}>Cancel</button>
                <button className="btn btn-primary" disabled={editBusy} onClick={async () => {
                  if (!state || !editDraft) return;
                  setEditBusy(true);
                  setEditError("");
                  try {
                    const { direction: _dir, ...editPayload } = editDraft;
                    const response = await fetch("/api/inbound-schedule", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ kind: "edit", version: state.visits.find((v) => v.id === editDraft.id)?.version, ...editPayload }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error || "Unable to update the delivery.");
                    setDate(editDraft.date);
                    setEditDraft(null);
                    toast.success("Scheduled delivery updated.");
                    await refresh();
                  } catch (error) {
                    setEditError(error instanceof Error ? error.message : "Unable to update the delivery.");
                  } finally {
                    setEditBusy(false);
                  }
                }}>Save changes</button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!printDraft} onOpenChange={(open) => { if (!open) setPrintDraft(null); }}>
        <DialogContent className="checkin-dialog">
          <DialogHeader>
            <DialogTitle>Print Entry / Exit Pass</DialogTitle>
            <DialogDescription>Enter document references, then open the print preview.</DialogDescription>
          </DialogHeader>
          {printDraft && (() => {
            const pv = state?.visits.find(v => v.id === printDraft.visitId);
            if (!pv) return null;
            return (
              <div className="checkin-form">
                <div className="form-grid">
                  <label>DR No. <input maxLength={30} value={printDraft.drNo} placeholder="e.g. 13449" onChange={e => setPrintDraft({ ...printDraft, drNo: e.target.value })} /></label>
                  <label>Invoice No. <input maxLength={50} value={printDraft.invoice} onChange={e => setPrintDraft({ ...printDraft, invoice: e.target.value })} /></label>
                </div>
                <div className="form-actions">
                  <button className="btn btn-outline" onClick={() => setPrintDraft(null)}>Cancel</button>
                  <button
                    className="btn btn-outline"
                    disabled={printSaving}
                    onClick={async () => {
                      if (!state) return;
                      setPrintSaving(true);
                      try {
                        await fetch("/api/operations", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            version: pv.version,
                            kind: "save_print_draft",
                            id: printDraft.visitId,
                            drNo: printDraft.drNo,
                            invoice: printDraft.invoice,
                            quantities: printDraft.quantities,
                            packagingWeights: printDraft.packagingWeights,
                            totalPackagingKg: printDraft.totalPackagingKg ?? "",
                          }),
                        });
                      } finally {
                        setPrintSaving(false);
                      }
                    }}
                  >
                    {printSaving ? "Saving…" : "Save"}
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      if (!state) return;
                      const site = state.sites.find(s => s.id === pv.plant);
                      const html = generateEntryExitPassHtml(pv, printDraft, site?.label ?? pv.plant, window.location.origin, !!site?.netOfPackaging, state.materialCatalog);
                      const pw = Math.round(screen.width * 0.5);
                      const ph = Math.round(screen.height * 0.5);
                      const px = Math.round((screen.width - pw) / 2);
                      const py = Math.round((screen.height - ph) / 2);
                      const w = window.open("", "_blank", `width=${pw},height=${ph},left=${px},top=${py},resizable=yes,scrollbars=yes`);
                      if (!w) { alert("Allow pop-ups to open the print preview."); return; }
                      w.document.write(html);
                      w.document.close();
                    }}
                  >
                    <Printer size={16} /> Open Print Preview
                  </button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Manual entry dialog */}
      <Dialog open={showManualEntry} onOpenChange={(open) => { if (!open) setShowManualEntry(false); }}>
        <DialogContent className="checkin-dialog wide-dialog" style={{ maxWidth: 760 }}>
          <DialogHeader>
            <DialogTitle>Manual {queueType === "return" ? "Return Delivery" : queueType === "outbound" ? "outbound" : "inbound"} entry</DialogTitle>
            <DialogDescription>Enter delivery details manually. Add a row for each product line on the same truck.</DialogDescription>
          </DialogHeader>
          <div className="checkin-form" style={{ overflowY: "auto", maxHeight: "60vh", paddingRight: 4 }}>
            {/* Date / time / doc type */}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
              <label>Date<input type="date" value={manualForm.date} onChange={(e) => setMF({ date: e.target.value })} /></label>
              <label>Scheduled time<input type="time" value={manualForm.time} onChange={(e) => setMF({ time: e.target.value })} /></label>
              <label>Doc type
                <select style={{ display:"flex", marginTop:7, width:"100%", height:42, border:"1px solid #d6dfe1", borderRadius:5, padding:"0 10px", fontSize:".875rem", background:"white", color:"#304c53" }}
                  value={manualForm.docType} onChange={(e) => setMF({ docType: e.target.value as VisitLine["type"] })}>
                  {queueType === "inbound"
                    ? <><option value="PO">PO – Purchase Order</option><option value="STO">STO – Stock Transfer Order</option><option value="DO">DO – Delivery Order</option><option value="RS">RS – Reservation</option><option value="SO">SO – Sales Order</option><option value="DD">DD – Direct Delivery</option></>
                    : queueType === "outbound"
                      ? <><option value="DO">DO – Delivery Order</option><option value="SH">SH – Shipment</option><option value="RS">RS – Reservation</option><option value="SO">SO – Sales Order</option><option value="DD">DD – Direct Delivery</option></>
                      : <><option value="RD">RD – Return Delivery</option><option value="SH">SH – Shipment</option></>}
                </select>
              </label>
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: queueType === "inbound" ? "1fr 1fr" : "1fr" }}>
              <label>Document number<input placeholder="e.g. 4500012345" value={manualForm.document} onChange={(e) => setMF({ document: e.target.value })} /></label>
              {queueType === "inbound" && <label>Supplier<input placeholder="Supplier name" value={manualForm.supplier} onChange={(e) => setMF({ supplier: e.target.value })} /></label>}
              {queueType === "inbound" && <label>Expected gross weight (kg) <span style={{ fontWeight: 400, color: "#9ab0a0" }}>{manualForm.docType === "DD" ? "(optional)" : ""}</span><input type="number" min="0.01" max="200000" step="0.01" placeholder="e.g. 32500" value={manualForm.expectedGrossKg} onChange={(e) => setMF({ expectedGrossKg: e.target.value })} /></label>}
            </div>
            {/* Truck */}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
              <label>Plate number<input placeholder="e.g. ABC 1234" value={manualForm.plate} onChange={(e) => setMF({ plate: e.target.value })} /></label>
              <label>Truck type<input placeholder="e.g. 10W" value={manualForm.truckType} onChange={(e) => setMF({ truckType: e.target.value })} /></label>
              <label>Hauler<input placeholder="Hauler / transporter" value={manualForm.hauler} onChange={(e) => setMF({ hauler: e.target.value })} /></label>
            </div>
            {/* People */}
            <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
              <label>Driver name<input value={manualForm.driver} onChange={(e) => setMF({ driver: e.target.value })} /></label>
              <label>Driver ID<input value={manualForm.driverId} onChange={(e) => setMF({ driverId: e.target.value })} /></label>
              <label>Contact number<input value={manualForm.contact} onChange={(e) => setMF({ contact: e.target.value })} /></label>
            </div>
            <div className="form-grid">
              <label>Helper name<input value={manualForm.helperName} onChange={(e) => setMF({ helperName: e.target.value })} /></label>
              <label>Helper ID<input value={manualForm.helperId} onChange={(e) => setMF({ helperId: e.target.value })} /></label>
            </div>
            {/* Product lines */}
            <div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
                <strong style={{ fontSize:".875rem", color:"#3d6045" }}>Product lines</strong>
                <button className="btn btn-outline" style={{ padding:"5px 10px", fontSize:".8125rem" }}
                  onClick={() => setManualForm((f) => ({ ...f, lines: [...f.lines, { item: String(f.lines.length + 1), material: "", product: "", quantity: "", materialType: "", expectedBags: "", actualBags: "" }] }))}>
                  <Plus size={13} /> Add line
                </button>
              </div>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:".875rem" }}>
                <thead>
                  <tr style={{ borderBottom:"1px solid #e0e9e3" }}>
                    <th style={{ textAlign:"left", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:48 }}>Item</th>
                    <th style={{ textAlign:"left", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:140 }}>Material code</th>
                    <th style={{ textAlign:"left", padding:"6px 8px", color:"#7a9080", fontWeight:500 }}>Product / description</th>
                    <th style={{ textAlign:"right", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:120 }}>Qty (kg)</th>
                    <th style={{ textAlign:"left", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:90 }}>Mat. type</th>
                    <th style={{ textAlign:"right", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:90 }}>Exp. bags</th>
                    <th style={{ textAlign:"right", padding:"6px 8px", color:"#7a9080", fontWeight:500, width:90 }}>Actual bags</th>
                    <th style={{ width:32 }} />
                  </tr>
                </thead>
                <tbody>
                  {manualForm.lines.map((line, i) => (
                    <tr key={i} style={{ borderBottom:"1px solid #f0f4f1" }}>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white" }} value={line.item} onChange={(e) => setLine(i, { item: e.target.value })} /></td>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white" }} placeholder="e.g. RM100001" value={line.material} onChange={(e) => setLine(i, { material: e.target.value })} /></td>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white" }} placeholder="Product name" value={line.product} onChange={(e) => setLine(i, { product: e.target.value })} /></td>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white", textAlign:"right" }} type="number" min={0} step="0.01" placeholder="0" value={line.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
                      <td style={{ padding:"4px 6px" }}><select style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white" }} value={line.materialType} onChange={(e) => setLine(i, { materialType: e.target.value as "" | "RM" | "FG" })}><option value="">—</option><option value="RM">RM</option><option value="FG">FG</option></select></td>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white", textAlign:"right" }} type="number" min={1} step="1" placeholder="0" value={line.expectedBags} onChange={(e) => setLine(i, { expectedBags: e.target.value })} /></td>
                      <td style={{ padding:"4px 6px" }}><input style={{ width:"100%", border:"1px solid #d6dfe1", borderRadius:5, padding:"6px 8px", fontSize:".875rem", color:"#304c53", background:"white", textAlign:"right" }} type="number" min={0} step="1" placeholder="0" value={line.actualBags} onChange={(e) => setLine(i, { actualBags: e.target.value })} /></td>
                      <td style={{ padding:"4px 4px" }}>
                        {manualForm.lines.length > 1 && (
                          <button style={{ background:"none", border:"none", cursor:"pointer", color:"#b96a6a", padding:4 }}
                            onClick={() => setManualForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-outline" onClick={() => setShowManualEntry(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => {
              const rows: InboundImportRow[] = manualForm.lines
                .filter((l) => queueType === "outbound" || l.material.trim() || l.product.trim())
                .map((l) => ({
                  date: manualForm.date,
                  time: manualForm.time,
                  type: manualForm.docType,
                  document: manualForm.document.trim(),
                  supplier: manualForm.supplier.trim(),
                  plate: manualForm.plate.trim(),
                  truckType: manualForm.truckType.trim(),
                  hauler: manualForm.hauler.trim(),
                  driver: manualForm.driver.trim(),
                  driverId: manualForm.driverId.trim(),
                  helperName: manualForm.helperName.trim(),
                  helperId: manualForm.helperId.trim(),
                  contact: manualForm.contact.trim(),
                  item: l.item.trim(),
                  material: l.material.trim(),
                  product: l.product.trim(),
                  quantity: parseFloat(l.quantity) || 0,
                  unit: "KG" as const,
                  ...(manualForm.expectedGrossKg && parseFloat(manualForm.expectedGrossKg) > 0
                    ? { expectedGrossKg: parseFloat(manualForm.expectedGrossKg) }
                    : {}),
                  ...(l.materialType ? { materialType: l.materialType as "RM" | "FG" } : {}),
                  ...(l.expectedBags && parseInt(l.expectedBags) > 0 ? { expectedBags: parseInt(l.expectedBags) } : {}),
                  ...(l.actualBags !== "" && parseInt(l.actualBags) >= 0 ? { actualBags: parseInt(l.actualBags) } : {}),
                }));
              if (!rows.length) return;
              setShowManualEntry(false);
              setImportError("");
              setImportEntry("manual");
              setImportRows(rows);
            }}>Review entry</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!importRows}
        onOpenChange={(open) => {
          if (!open && !importBusy) setImportRows(null);
        }}
      >
        <DialogContent className="checkin-dialog wide-dialog">
          <DialogHeader>
            <DialogTitle>Review {queueType === "return" ? "Return Delivery" : queueType === "outbound" ? "outbound" : "inbound"} schedule upload</DialogTitle>
            <DialogDescription>
              {importRows?.length ?? 0} product rows for {state?.sites.find((s) => s.id === plant)?.label ?? plant}. Rows with the same truck plate, date, and time become one appointment.
            </DialogDescription>
          </DialogHeader>
          {importError && <p className="form-error">{importError}</p>}
          <div className="table-scroll">
            <table className="delivery-table">
              <thead><tr><th>Date / time</th><th>Type / document</th><th>Plate</th><th>Truck type</th><th>Driver</th><th>Helper</th><th>Contact</th><th>Hauler</th><th>Product</th><th>Material type</th><th>Expected kg</th><th>Expected bags</th><th>Actual bags</th></tr></thead>
              <tbody>
                {(importRows ?? []).slice(0, 12).map((row, index) => (
                  <tr key={index}><td>{row.date} {row.time}</td><td>{queueType === "outbound" ? "DO" : queueType === "return" ? "RD" : row.type} {row.document}</td><td>{row.plate || "Unassigned"}</td><td>{row.truckType || "—"}</td><td>{row.driver || "—"}{row.driverId ? <><br /><small>{row.driverId}</small></> : null}</td><td>{row.helperName || "—"}{row.helperId ? <><br /><small>{row.helperId}</small></> : null}</td><td>{row.contact || "—"}</td><td>{row.hauler || "—"}</td><td>{row.material} - {row.product}</td><td>{row.materialType ?? "—"}</td><td>{row.quantity.toLocaleString()}</td><td>{row.expectedBags?.toLocaleString() ?? "—"}</td><td>{row.actualBags?.toLocaleString() ?? "—"}</td></tr>
                ))}
              </tbody>
            </table>
            {(importRows?.length ?? 0) > 12 && <p className="small-description">Showing the first 12 rows; all rows will be imported.</p>}
          </div>
          <div className="form-actions">
            <button className="btn btn-outline" disabled={importBusy} onClick={() => setImportRows(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={importBusy || !importRows?.length || !state} onClick={async () => {
              if (!importRows || !state) return;
              setImportBusy(true);
              try {
                const response = await fetch("/api/inbound-import", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ plant, deliveryType: queueType, rows: importRows, entry: importEntry }),
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || "Unable to import the schedule.");
                setDate(importRows[0].date);
                setImportRows(null);
                toast.success(`${result.imported} ${queueType === "return" ? "return" : queueType} appointments processed (${result.products} product rows).`);
                await refresh();
              } catch (error) {
                setImportError(error instanceof Error ? error.message : "Unable to import the schedule.");
              } finally {
                setImportBusy(false);
              }
            }}>{importBusy ? "Importing..." : "Import schedule"}</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <DialogContent className="checkin-dialog">
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "checkin"
                ? "Check in truck"
                : dialog?.kind === "cancel_delivery"
                  ? "Reject delivery"
                  : "Place truck on hold"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "checkin"
                ? "Record the arriving truck. A queue number will be assigned automatically."
                : dialog?.kind === "cancel_delivery"
                  ? "Record why this scheduled delivery is rejected before check-in. It can be checked in back later."
                  : "Record why the truck cannot continue. Arrival priority is retained."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="checkin-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                dialog &&
                (await run(
                  {
                    kind: dialog.kind,
                    id: dialog.id,
                    ...(dialog.kind === "checkin"
                      ? {
                          plate: form.plate,
                          driver: form.driver,
                          carrier: form.carrier,
                        }
                      : { reason: form.reason }),
                  },
                  dialog.kind === "checkin"
                    ? "Truck checked in"
                    : dialog.kind === "cancel_delivery"
                      ? "Delivery rejected"
                      : "Truck placed on hold",
                ))
              )
                setDialog(null);
            }}
          >
            {dialog?.kind === "checkin" ? (
              <>
                <label>
                  Scheduled delivery
                  <Pick
                    value={dialog.id}
                    onChange={(id) => {
                      const v = state?.visits.find((v) => v.id === id);
                      if (v) openCheck(v);
                    }}
                    label="Scheduled delivery"
                    className="full-width"
                  >
                    {active
                      .filter((v) => v.stage === "scheduled")
                      .map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.time}  -  {v.lines[0].document}  -  {v.origin}
                        </SelectItem>
                      ))}
                  </Pick>
                </label>
                <label>
                  Truck plate
                  <input
                    required
                    value={form.plate}
                    maxLength={20}
                    onChange={(e) =>
                      setForm({ ...form, plate: e.target.value.toUpperCase() })
                    }
                  />
                </label>
                <label>
                  Driver name
                  <input
                    required
                    value={form.driver}
                    maxLength={100}
                    onChange={(e) =>
                      setForm({ ...form, driver: e.target.value })
                    }
                  />
                </label>
                <label>
                  Haulier
                  <input
                    value={form.carrier}
                    maxLength={150}
                    onChange={(e) =>
                      setForm({ ...form, carrier: e.target.value })
                    }
                  />
                </label>
              </>
            ) : (
              <label>
                {dialog?.kind === "cancel_delivery" ? "Reason for rejecting" : "Hold reason"}
                <textarea
                  required
                  value={form.reason}
                  maxLength={1000}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </label>
            )}
            <div className="form-actions">
              <button
                className="btn btn-outline"
                type="button"
                onClick={() => setDialog(null)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy} type="submit">
                {busy ? "Saving..." : "Confirm"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!qrVisit}
        onOpenChange={(open) => {
          if (!open) setQrId("");
        }}
      >
        <DialogContent className="qr-dialog">
          <DialogHeader>
            <DialogTitle>Trucker tracking pass</DialogTitle>
            <DialogDescription>
              {qrVisit?.plate || "Truck not assigned"}  -  {qrVisit?.direction}  - {" "}
              {qrVisit && ticket(qrVisit)}
            </DialogDescription>
          </DialogHeader>
          {qrImage ? (
            <img
              className="qr-image"
              src={qrImage}
              width={280}
              height={280}
              alt={"QR code to track " + (qrVisit?.plate || "this delivery")}
            />
          ) : (
            <div className="qr-loading">
              <Loader2 className="animate-spin" />
            </div>
          )}
          <p className="qr-instruction">
            Scan with your phone’s camera to follow this delivery.
          </p>
          <div className="qr-actions">
            <a
              className="btn btn-green"
              href={trackingUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open tracker <ArrowRight size={16} />
            </a>
            <button
              className="btn btn-outline"
              onClick={() =>
                navigator.clipboard
                  .writeText(trackingUrl)
                  .then(() => toast.success("Tracking link copied"))
                  .catch(() =>
                    toast.error("Copy the tracking URL shown below."),
                  )
              }
            >
              <Copy size={16} /> Copy link
            </button>
            {qrImage && (
              <a
                className="btn btn-outline"
                href={qrImage}
                download={"SMF_Truck_Pass_" + qrVisit?.id + ".png"}
              >
                <Download size={16} /> QR image
              </a>
            )}
          </div>
          <input
            aria-label="Tracking link"
            className="qr-link"
            readOnly
            value={trackingUrl}
            onFocus={(e) => e.currentTarget.select()}
          />
          <p className="qr-private">
            Keep this pass private. Anyone with the link can view this truck’s
            process status. Pass expires{" "}
            {qrVisit &&
              new Date(qrVisit.tokenExpires).toLocaleDateString("en-GB")}
            .
          </p>
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              qrVisit &&
              void run(
                { kind: "renew_qr", id: qrVisit.id },
                "New QR pass created; previous pass invalidated",
              )
            }
          >
            Renew pass and invalidate previous QR
          </button>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!email}
        onOpenChange={(open) => {
          if (!open) {
            setEmailId("");
            setNotifyRecipient("");
            setNotifyRemarks("");
          }
        }}
      >
        <DialogContent className="email-dialog">
          <DialogHeader>
            <DialogTitle>Supervisor notification</DialogTitle>
            <DialogDescription>
              {email?.status === "sent"
                ? "Previously accepted by the email gateway. You can resend if needed."
                : "Preview of the saved notification. This preview does not send an email."}
            </DialogDescription>
          </DialogHeader>
          {email && (
            <>
              <dl className="email-meta">
                <dt>To</dt>
                <dd>{email.to.join(", ") || "No assigned supervisors"}</dd>
                <dt>Subject</dt>
                <dd>{email.subject}</dd>
              </dl>
              <pre className="email-body">{email.body}</pre>
              <a
                className="text-button"
                href={
                  "/?view=approvals&visit=" + encodeURIComponent(email.visitId)
                }
              >
                Review this delivery in the application
              </a>
              <div className="source-notice">{email.detail}</div>
              {email.to.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <label htmlFor="notify-recipient">Recipient</label>
                  <select
                    id="notify-recipient"
                    className="input"
                    value={notifyRecipient || email.to[0]}
                    onChange={(e) => setNotifyRecipient(e.target.value)}
                  >
                    {email.to.map((addr) => (
                      <option key={addr} value={addr}>{addr}</option>
                    ))}
                  </select>
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label htmlFor="notify-remarks">Remarks (optional)</label>
                <textarea
                  id="notify-remarks"
                  className="input"
                  rows={5}
                  maxLength={1000}
                  placeholder="Add a remark to include in the email…"
                  value={notifyRemarks}
                  onChange={(e) => setNotifyRemarks(e.target.value)}
                />
              </div>
              <button
                className="btn btn-primary"
                disabled={
                  busy ||
                  !state?.capabilities.emailConfigured ||
                  !state.emailEnabled ||
                  ["sending", "unknown"].includes(email.status)
                }
                onClick={() =>
                  void run(
                    {
                      kind: "notify",
                      id: email.id,
                      notifyRecipient: notifyRecipient || email.to[0],
                      notifyRemarks: notifyRemarks.trim() || undefined,
                    },
                    "Notification processed",
                  )
                }
              >
                <Mail size={17} /> {email.status === "sent" ? "Resend to assigned supervisors" : "Send to assigned supervisors"}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
function CalendarIcon() {
  return <Clock3 />;
}
function EmptyMessage({ text }: { text: string }) {
  return (
    <div className="empty-message">
      <Package size={27} />
      <p>{text}</p>
    </div>
  );
}
function ReadingHistory({ visit }: { visit: Visit }) {
  return (
    <section className="readings-history">
      <h3>Recorded weighings</h3>
      {visit.readings.length ? (
        visit.readings.map((r, i) => (
          <div key={i}>
            <span className="reading-number">{i + 1}</span>
            <div>
              <strong>
                {kg(r.kg)} kg <span className="source-tag">{r.source}</span>
              </strong>
              {r.label && <p className="reading-label">{r.label}</p>}
              <p>
                {r.device}  -  {clock(r.at)} PHT  -  {r.by}
              </p>
              <small>{r.reason}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="small-description">No weights have been captured yet.</p>
      )}
    </section>
  );
}

function SettingsPanel({
  state,
  plant,
  busy,
  run,
}: {
  state: Workspace;
  plant: string;
  busy: boolean;
  run: (input: Input, success: string) => Promise<boolean>;
}) {
  const defaultCompany =
    state.sites.find((item) => item.id === plant)?.company ?? state.companyCodes[0]?.id ?? "1000";
  const defaultPlant =
    state.sites.find((item) => item.id === plant && item.company === defaultCompany)
      ?.id ?? state.sites.find((item) => item.company === defaultCompany)?.id ?? "";
  const firstMaterial =
    state.visits
      .find((visit) => visit.company === defaultCompany && visit.plant === defaultPlant)
      ?.lines[0]?.material ?? state.materialCatalog[0]?.code ?? "RM-100101";
  const [company, setCompany] = useState(defaultCompany),
    [configPlant, setConfigPlant] = useState(defaultPlant),
    [level, setLevel] = useState<ToleranceLevel>("company"),
    [material, setMaterial] = useState(firstMaterial),
    [direction, setDirection] = useState<Direction>("inbound"),
    [materialType, setMaterialType] = useState<"" | "FG" | "RM">("");
  const selectorKey = toleranceRuleKey({
    level,
    company,
    plant: configPlant,
    material,
    ...(materialType ? { materialType } : {}),
    direction,
  });
  function selectedRule(): Rule {
    const direct = state.rules[selectorKey];
    if (direct) return { ...direct };
    if (level === "material")
      return {
        ...resolveTolerance(
          state,
          { company, plant: configPlant, direction },
          material,
          materialType || undefined,
        ),
      };
    return {
      ...(state.rules[
        toleranceRuleKey({ level: "company", company, direction })
      ] ?? { unit: "percent", shortage: 1, excess: 1, version: 1 }),
    };
  }
  const [rule, setRule] = useState<Rule>(selectedRule());
  const [process, setProcess] = useState<ProcessTemplate>(
    state.processes[processKey(company, direction)] ??
      processFor(state, { company, direction }),
  );
  const [emailEnabled, setEmailEnabled] = useState(state.emailEnabled),
    [draftRevision, setDraftRevision] = useState(state.configRevision);
  const [dirty, setDirty] = useState(false);
  const settingsSnapshot = JSON.stringify({
    rule: state.rules[selectorKey],
    process: state.processes[processKey(company, direction)],
    emailEnabled: state.emailEnabled,
  });
  const baseSettings = useRef(settingsSnapshot);
  useEffect(() => {
    if (!dirty) baseSettings.current = settingsSnapshot;
    else if (baseSettings.current === settingsSnapshot)
      setDraftRevision(state.configRevision);
  }, [dirty, settingsSnapshot, state.configRevision]);
  function loadDraft() {
    setRule(selectedRule());
    setProcess(
      structuredClone(
        state.processes[processKey(company, direction)] ??
          processFor(state, { company, direction }),
      ),
    );
    setEmailEnabled(state.emailEnabled);
    setDraftRevision(state.configRevision);
    setDirty(false);
  }
  const selection = [company, configPlant, level, material, direction, materialType].join(":");
  const lastKey = useRef(selection);
  useEffect(() => {
    if (lastKey.current !== selection) {
      lastKey.current = selection;
      setRule(selectedRule());
      setProcess(
        structuredClone(
          state.processes[processKey(company, direction)] ??
            processFor(state, { company, direction }),
        ),
      );
      setEmailEnabled(state.emailEnabled);
      setDraftRevision(state.configRevision);
      setDirty(false);
    } else if (!dirty) {
      setRule(selectedRule());
      setProcess(
        structuredClone(
          state.processes[processKey(company, direction)] ??
            processFor(state, { company, direction }),
        ),
      );
      setEmailEnabled(state.emailEnabled);
      setDraftRevision(state.configRevision);
    }
  }, [selection, state, dirty]);
  const companyPlants = state.sites.filter((item) => item.company === company);
  const materials = state.materialCatalog;
  const configuredRule = state.rules[selectorKey];
  return (
    <div className="settings-layout">
      <div className="settings-main">
        <section className="settings-card">
          <Collapsible>
            <div className="aside-heading">
              <h2>
                <Settings2 size={19} /> Tolerance hierarchy
              </h2>
              <div className="settings-card-header-actions">
                <span className="small-description">
                  {configuredRule
                    ? level + " rule  -  v" + configuredRule.version
                    : "New " + level + " override  -  inherited values shown"}
                </span>
                <CollapsibleTrigger
                  className="icon-button"
                  aria-label="Toggle Tolerance hierarchy section"
                >
                  <ChevronDown size={18} />
                </CollapsibleTrigger>
              </div>
            </div>
            <CollapsibleContent>
          <div className="form-grid">
            <label>
              Company
              <Pick
                value={company}
                onChange={(nextCompany) => {
                  const nextPlant = state.sites.find(
                    (item) => item.company === nextCompany,
                  )?.id ?? "";
                  const nextMaterial =
                    state.visits.find(
                      (visit) =>
                        visit.company === nextCompany &&
                        visit.plant === nextPlant,
                    )?.lines[0]?.material ?? state.materialCatalog[0]?.code ?? "RM-100101";
                  setCompany(nextCompany);
                  setConfigPlant(nextPlant);
                  setMaterial(nextMaterial);
                }}
                label="Tolerance company"
                className="full-width"
              >
                {state.companyCodes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </Pick>
            </label>
            <label>
              Delivery direction
              <Pick
                value={direction}
                onChange={(d) => setDirection(d as Direction)}
                label="Tolerance direction"
                className="full-width"
              >
                <SelectItem value="inbound">Inbound</SelectItem>
                <SelectItem value="outbound">Outbound</SelectItem>
              </Pick>
            </label>
            <label>
              Configuration level
              <Pick
                value={level}
                onChange={(value) => setLevel(value as ToleranceLevel)}
                label="Tolerance configuration level"
                className="full-width"
              >
                <SelectItem value="company">Company default</SelectItem>
                <SelectItem value="plant">Plant override</SelectItem>
                <SelectItem value="material">Material override</SelectItem>
              </Pick>
            </label>
            <label>
              Material type
              <Pick
                value={materialType || "ALL"}
                onChange={(value) => setMaterialType(value === "ALL" ? "" : (value as "FG" | "RM"))}
                label="Tolerance material type"
                className="full-width"
              >
                <SelectItem value="ALL">All material types</SelectItem>
                <SelectItem value="FG">FG - Finished goods</SelectItem>
                <SelectItem value="RM">RM - Raw material</SelectItem>
              </Pick>
            </label>
            {level !== "company" && (
              <label>
                Plant
                <Pick
                  value={configPlant}
                  onChange={(nextPlant) => {
                    setConfigPlant(nextPlant);
                    setMaterial(
                      state.visits.find(
                        (visit) =>
                          visit.company === company &&
                          visit.plant === nextPlant,
                      )?.lines[0]?.material ?? state.materialCatalog[0]?.code ?? "RM-100101",
                    );
                  }}
                  label="Tolerance plant"
                  className="full-width"
                >
                  {companyPlants.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </Pick>
              </label>
            )}
            {level === "material" && (
              <label>
                Material
                <Pick
                  value={material}
                  onChange={setMaterial}
                  label="Tolerance material"
                  className="full-width"
                >
                  {materials.map((item) => (
                    <SelectItem key={item.code} value={item.code}>
                      {item.code}{"\u00b7"}{item.description}
                    </SelectItem>
                  ))}
                </Pick>
              </label>
            )}
            <label>
              Tolerance unit
              <Pick
                value={rule.unit}
                onChange={(unit) => {
                  setRule({ ...rule, unit: unit as Rule["unit"] });
                  setDirty(true);
                }}
                label="Tolerance unit"
                className="full-width"
              >
                <SelectItem value="percent">
                  Percentage of expected net weight
                </SelectItem>
                <SelectItem value="kg">Absolute kilograms</SelectItem>
              </Pick>
            </label>
            <label>
              Allowed shortage ({rule.unit === "kg" ? "kg" : "%"})
              <input
                type="number"
                min="0"
                max={rule.unit === "percent" ? "100" : "200000"}
                step="0.01"
                value={Number.isNaN(rule.shortage) ? "" : rule.shortage}
                onChange={(e) => {
                  setRule({
                    ...rule,
                    shortage:
                      e.target.value === "" ? NaN : Number(e.target.value),
                  });
                  setDirty(true);
                }}
              />
            </label>
            <label>
              Allowed excess ({rule.unit === "kg" ? "kg" : "%"})
              <input
                type="number"
                min="0"
                max={rule.unit === "percent" ? "100" : "200000"}
                step="0.01"
                value={Number.isNaN(rule.excess) ? "" : rule.excess}
                onChange={(e) => {
                  setRule({
                    ...rule,
                    excess:
                      e.target.value === "" ? NaN : Number(e.target.value),
                  });
                  setDirty(true);
                }}
              />
            </label>
          </div>
          <p className="capture-note">
            Rule precedence is material → plant → company. A value exactly on
            the matched limit passes. Every product ticket stores the level and
            rule version used, so later configuration changes do not rewrite a
            completed comparison.
          </p>
            </CollapsibleContent>
          </Collapsible>
        </section>
        <section className="settings-card">
          <Collapsible>
            <div className="aside-heading">
              <div>
                <h2>
                  <ListOrdered size={19} /> Company process steps
                </h2>
                <p className="small-description">
                  {state.companyCodes.find((item) => item.id === company)?.name}  - {" "}
                  {direction}  -  Template v
                  {state.processes[processKey(company, direction)]?.version ?? 1}
                </p>
              </div>
              <div className="settings-card-header-actions">
                <span className="count-badge">
                  {process.steps.filter((step) => step.enabled).length} active
                </span>
                <CollapsibleTrigger
                  className="icon-button"
                  aria-label="Toggle Company process steps section"
                >
                  <ChevronDown size={18} />
                </CollapsibleTrigger>
              </div>
            </div>
            <CollapsibleContent>
          <p className="capture-note">
            Rename, enable, and order the process shown to operators and
            truckers. Core weighing and clearance controls remain required.
          </p>
          <div className="process-config-list">
            {process.steps.map((step, index) => (
              <div className="process-config-row" key={step.id}>
                <span className="process-order">{index + 1}</span>
                <div className="process-config-copy">
                  <label>
                    <span>{step.id.replaceAll("_", " ")}</span>
                    <input
                      value={step.label}
                      maxLength={80}
                      onChange={(event) => {
                        const steps = process.steps.map((item) =>
                          item.id === step.id
                            ? { ...item, label: event.target.value }
                            : item,
                        );
                        setProcess({ ...process, steps });
                        setDirty(true);
                      }}
                    />
                  </label>
                  <small>
                    {step.required
                      ? "Required system step"
                      : step.enabled
                        ? "Included in this company flow"
                        : "Hidden from this company flow"}
                  </small>
                </div>
                <Switch
                  aria-label={"Enable " + step.label}
                  checked={step.enabled}
                  disabled={step.required}
                  onCheckedChange={(enabled) => {
                    setProcess({
                      ...process,
                      steps: process.steps.map((item) =>
                        item.id === step.id ? { ...item, enabled } : item,
                      ),
                    });
                    setDirty(true);
                  }}
                />
                <div className="process-move-buttons">
                  <button
                    className="icon-button"
                    aria-label={"Move " + step.label + " up"}
                    disabled={index === 0}
                    onClick={() => {
                      const steps = [...process.steps];
                      [steps[index - 1], steps[index]] = [
                        steps[index],
                        steps[index - 1],
                      ];
                      setProcess({ ...process, steps });
                      setDirty(true);
                    }}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={"Move " + step.label + " down"}
                    disabled={index === process.steps.length - 1}
                    onClick={() => {
                      const steps = [...process.steps];
                      [steps[index], steps[index + 1]] = [
                        steps[index + 1],
                        steps[index],
                      ];
                      setProcess({ ...process, steps });
                      setDirty(true);
                    }}
                  >
                    <ArrowDown size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
            </CollapsibleContent>
          </Collapsible>
        </section>
        <CompanyCodesPanel state={state} run={run} />
        <SitesPanel state={state} run={run} />
        <ScaleDevicesPanel isAdmin={state.actor.isAdmin} sites={state.sites} />
        <MaterialCatalogPanel state={state} run={run} />
        <RecipientsPanel state={state} run={run} />
        <UsersPanel isAdmin={state.actor.isAdmin} sites={state.sites} />
        <LoginActivityPanel isAdmin={state.actor.isAdmin} />
        <SmtpPanel isAdmin={state.actor.isAdmin} />
        <section className="settings-card">
          <Collapsible>
            <div className="aside-heading">
              <div>
                <h2>
                  <Mail size={19} /> Email notifications
                </h2>
                <p className="small-description">
                  Create and review exception-email records for the assigned
                  site supervisors.
                </p>
              </div>
              <div className="settings-card-header-actions">
                <Switch
                  aria-label="Enable email sending"
                  checked={emailEnabled}
                  disabled={
                    !state.actor.isAdmin || !state.capabilities.emailConfigured
                  }
                  onCheckedChange={(enabled) => {
                    setEmailEnabled(enabled);
                    setDirty(true);
                  }}
                />
                <CollapsibleTrigger
                  className="icon-button"
                  aria-label="Toggle Email notifications section"
                >
                  <ChevronDown size={18} />
                </CollapsibleTrigger>
              </div>
            </div>
            <CollapsibleContent>
          <div className="source-notice">
            {state.capabilities.emailConfigured
              ? "SMTP is configured. When enabled, new weight exceptions notify the assigned supervisors."
              : "SMTP is not configured yet. Set it up in Manage SMTP above to notify recipients for real."}
          </div>
            </CollapsibleContent>
          </Collapsible>
        </section>
        <div className="settings-actions">
          <button
            className="btn btn-outline"
            onClick={loadDraft}
          >
            Reload saved configuration
          </button>
          <button
            className="btn btn-primary"
            disabled={
              busy ||
              !state.actor.isAdmin ||
              !dirty ||
              !Number.isFinite(rule.shortage) ||
              !Number.isFinite(rule.excess)
            }
            onClick={async () => {
              if (
                await run(
                  {
                    kind: "settings",
                    configRevision: draftRevision,
                    company,
                    level,
                    ...(level === "company" ? {} : { plant: configPlant }),
                    ...(level === "material" ? { material } : {}),
                    ...(materialType ? { materialType } : {}),
                    direction,
                    rule,
                    process,
                    emailEnabled,
                  },
                  "Configuration settings saved",
                )
              )
                setDirty(false);
            }}
          >
            Save configuration
          </button>
        </div>
        {!state.actor.isAdmin && (
          <p className="capture-note">
            Only the administrator can change these settings.
          </p>
        )}
      </div>
      <aside className="settings-aside">
        <div className="call-card">
          <Scale size={30} />
          <h3>Configuration precedence</h3>
          <p>
            Material overrides plant; plant overrides company. At each level a
            rule for the product's material type (FG or RM) is used before the
            rule for all types. Mixed-product
            trucks keep a separate comparison and applied rule on every
            weighing ticket.
          </p>
        </div>
        <section className="settings-card">
          <Collapsible>
            <div className="aside-heading">
              <h2>Connection status</h2>
              <CollapsibleTrigger
                className="icon-button"
                aria-label="Toggle Connection status section"
              >
                <ChevronDown size={18} />
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
          <ul className="connection-list">
            <li>
              <span>S/4HANA</span>
              <strong>Sample data</strong>
            </li>
            <li>
              <span>Weighbridge</span>
              <strong>
                {state.capabilities.scaleConfigured
                  ? "Gateway configured"
                  : "Not connected"}
              </strong>
            </li>
            <li>
              <span>Email gateway</span>
              <strong>
                {state.capabilities.emailConfigured
                  ? "Configured"
                  : "Not connected"}
              </strong>
            </li>
            <li>
              <span>Driver access</span>
              <strong>QR pass access</strong>
            </li>
          </ul>
          <p className="capture-note">
            Drivers can open their individual QR passes using the link or QR code on each delivery.
          </p>
            </CollapsibleContent>
          </Collapsible>
        </section>
        {state.audit.length > 0 && (
          <section className="settings-card">
            <Collapsible>
              <div className="aside-heading">
                <h2>Settings history</h2>
                <CollapsibleTrigger
                  className="icon-button"
                  aria-label="Toggle Settings history section"
                >
                  <ChevronDown size={18} />
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent>
            {state.audit
              .slice(-5)
              .reverse()
              .map((e, i) => (
                <div className="settings-audit" key={i}>
                  <strong>
                    {clock(e.at)}  -  {e.by}
                  </strong>
                  <p>{e.text.replace(/(?:\u00c2)?\u00b7/g, " - ")}</p>
                </div>
              ))}
              </CollapsibleContent>
            </Collapsible>
          </section>
        )}
      </aside>
    </div>
  );
}
function CompanyCodesPanel({
  state,
  run,
}: {
  state: Workspace;
  run: (input: Input, success: string) => Promise<boolean>;
}) {
  const [companyId, setCompanyId] = useState(""),
    [companyName, setCompanyName] = useState("");
  const isAdmin = state.actor.isAdmin;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <Factory size={19} /> Company codes
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Company codes section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            Company codes used for tolerance rules and process configuration.
            A company code with active deliveries cannot be removed.
          </p>
          <div className="supervisor-list">
            {state.companyCodes.map((c) => (
              <div key={c.id}>
                <div>
                  <strong>{c.name}</strong>
                  <p className="mono">{c.id}</p>
                </div>
                {isAdmin && (
                  <button
                    className="icon-button"
                    aria-label={"Remove company " + c.id}
                    onClick={() =>
                      void run(
                        { kind: "remove_company", companyId: c.id },
                        "Company code removed",
                      )
                    }
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {isAdmin && (
            <div className="add-person">
              <div className="form-grid">
                <label>
                  Company code
                  <input
                    value={companyId}
                    maxLength={10}
                    placeholder="e.g. 3000"
                    onChange={(e) =>
                      setCompanyId(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                      )
                    }
                  />
                </label>
                <label>
                  Company name
                  <input
                    value={companyName}
                    maxLength={100}
                    placeholder="e.g. SMF Poultry  -  Company 3000"
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </label>
              </div>
              <button
                className="btn btn-outline"
                disabled={!companyId.trim() || !companyName.trim()}
                onClick={async () => {
                  if (
                    await run(
                      {
                        kind: "add_company",
                        companyId: companyId.trim(),
                        companyName: companyName.trim(),
                      },
                      "Company code added",
                    )
                  ) {
                    setCompanyId("");
                    setCompanyName("");
                  }
                }}
              >
                Add company code
              </button>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
function SitesPanel({
  state,
  run,
}: {
  state: Workspace;
  run: (input: Input, success: string) => Promise<boolean>;
}) {
  const [siteId, setSiteId] = useState(""),
    [siteLabel, setSiteLabel] = useState(""),
    [siteCompany, setSiteCompany] = useState(state.companyCodes[0]?.id ?? "");
  const isAdmin = state.actor.isAdmin;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <MapPin size={19} /> Sites
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Sites section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            Sites (plants) where trucks are weighed. A site with active
            deliveries cannot be removed.
          </p>
          <div className="supervisor-list">
            {state.sites.map((p) => (
              <div key={p.id}>
                <div>
                  <strong>{p.label}</strong>
                  <p>
                    <span className="mono">{p.id}</span>  - {" "}
                    {state.companyCodes.find((c) => c.id === p.company)?.name ??
                      p.company}
                  </p>
                  <p className="small-description" style={{ marginTop: 2 }}>
                    Net of packaging: <strong>{p.netOfPackaging ? "Active" : "Inactive"}</strong>
                  </p>
                </div>
                {isAdmin && (
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <button
                      className={`btn btn-outline${p.netOfPackaging ? " btn-active" : ""}`}
                      style={{ fontSize: "0.78rem", padding: "2px 8px" }}
                      title={p.netOfPackaging ? "Disable net-of-packaging for this site" : "Enable net-of-packaging for this site"}
                      onClick={() =>
                        void run(
                          { kind: "toggle_site_packaging", siteId: p.id },
                          `Net-of-packaging ${p.netOfPackaging ? "disabled" : "enabled"} for ${p.label}`,
                        )
                      }
                    >
                      {p.netOfPackaging ? "Packaging ON" : "Packaging OFF"}
                    </button>
                    <button
                      className="icon-button"
                      aria-label={"Remove site " + p.id}
                      onClick={() =>
                        void run(
                          { kind: "remove_site", siteId: p.id },
                          "Site removed",
                        )
                      }
                    >
                      <X size={17} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {isAdmin && (
            <div className="add-person">
              <div className="form-grid">
                <label>
                  Site code
                  <input
                    value={siteId}
                    maxLength={10}
                    placeholder="e.g. MNL"
                    onChange={(e) =>
                      setSiteId(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                      )
                    }
                  />
                </label>
                <label>
                  Site label
                  <input
                    value={siteLabel}
                    maxLength={100}
                    placeholder="e.g. Manila  -  NCR"
                    onChange={(e) => setSiteLabel(e.target.value)}
                  />
                </label>
                <label>
                  Company
                  <Pick
                    value={siteCompany}
                    onChange={setSiteCompany}
                    label="Site company"
                    className="full-width"
                  >
                    {state.companyCodes.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </Pick>
                </label>
              </div>
              <button
                className="btn btn-outline"
                disabled={!siteId.trim() || !siteLabel.trim() || !siteCompany}
                onClick={async () => {
                  if (
                    await run(
                      {
                        kind: "add_site",
                        siteId: siteId.trim(),
                        siteLabel: siteLabel.trim(),
                        siteCompany,
                      },
                      "Site added",
                    )
                  ) {
                    setSiteId("");
                    setSiteLabel("");
                  }
                }}
              >
                Add site
              </button>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
function MaterialCatalogPanel({
  state,
  run,
}: {
  state: Workspace;
  run: (input: Input, success: string) => Promise<boolean>;
}) {
  const [code, setCode] = useState(""),
    [description, setDescription] = useState("");
  const [pkgDraft, setPkgDraft] = useState<{ code: string; weight: string } | null>(null);
  const [catalogSearch, setCatalogSearch] = useState("");
  const isAdmin = state.actor.isAdmin;
  const filteredCatalog = catalogSearch.trim()
    ? state.materialCatalog.filter((item) => {
        const q = catalogSearch.toLowerCase();
        return item.code.toLowerCase().includes(q) || item.description.toLowerCase().includes(q);
      })
    : state.materialCatalog;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <Package size={19} /> Material catalog
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Material catalog section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            Materials here stay available for tolerance settings even when they
            are not on a current delivery schedule. Existing schedule materials
            are added automatically.
          </p>
          {state.materialCatalog.length > 0 && (
            <input
              type="search"
              placeholder="Search by code or description…"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              style={{ marginBottom: 8, width: "100%" }}
            />
          )}
          <div className="supervisor-list">
            {filteredCatalog.map((item) => (
              <div key={item.code}>
                <div>
                  <strong>{item.description}</strong>
                  <p className="mono">{item.code}</p>
                  <p className="small-description" style={{ marginTop: 2 }}>
                    Pkg weight: <strong>{item.packagingWeight != null ? item.packagingWeight + " kg" : "—"}</strong>
                  </p>
                  {pkgDraft?.code === item.code && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                      <input
                        type="number"
                        min="0"
                        max="200000"
                        step="0.001"
                        placeholder="kg per unit"
                        style={{ width: 110 }}
                        value={pkgDraft.weight}
                        onChange={(e) => setPkgDraft({ ...pkgDraft, weight: e.target.value })}
                      />
                      <button className="btn btn-primary" style={{ fontSize: "0.78rem", padding: "2px 8px" }} onClick={async () => {
                        const w = parseFloat(pkgDraft.weight);
                        if (isNaN(w) || w < 0) return;
                        if (await run({ kind: "update_material", materialCode: item.code, packagingWeight: w }, "Packaging weight updated")) {
                          setPkgDraft(null);
                        }
                      }}>Save</button>
                      <button className="btn btn-outline" style={{ fontSize: "0.78rem", padding: "2px 8px" }} onClick={() => setPkgDraft(null)}>Cancel</button>
                    </div>
                  )}
                </div>
                {isAdmin && pkgDraft?.code !== item.code && (
                  <button
                    className="icon-button"
                    aria-label={"Set packaging weight for " + item.code}
                    title="Set packaging weight"
                    onClick={() => setPkgDraft({ code: item.code, weight: item.packagingWeight != null ? String(item.packagingWeight) : "" })}
                  >
                    <Package size={16} />
                  </button>
                )}
              </div>
            ))}
            {!state.materialCatalog.length && (
              <p className="small-description">No materials have been added.</p>
            )}
            {state.materialCatalog.length > 0 && filteredCatalog.length === 0 && (
              <p className="small-description">No materials match your search.</p>
            )}
          </div>
          {isAdmin && (
            <div className="add-person">
              <div className="form-grid">
                <label>
                  Material code
                  <input
                    value={code}
                    maxLength={40}
                    placeholder="e.g. RM-100101"
                    onChange={(event) =>
                      setCode(event.target.value.toUpperCase())
                    }
                  />
                </label>
                <label>
                  Material description
                  <input
                    value={description}
                    maxLength={150}
                    placeholder="e.g. Yellow corn"
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
              </div>
              <button
                className="btn btn-outline"
                disabled={!code.trim() || !description.trim()}
                onClick={async () => {
                  if (
                    await run(
                      {
                        kind: "add_material",
                        materialCode: code.trim(),
                        materialDescription: description.trim(),
                      },
                      "Material added to catalog",
                    )
                  ) {
                    setCode("");
                    setDescription("");
                  }
                }}
              >
                Add material
              </button>
            </div>
          )}
          {!isAdmin && (
            <p className="capture-note">
              Only the administrator can manage the material catalog.
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
function RecipientsPanel({
  state,
  run,
}: {
  state: Workspace;
  run: (input: Input, success: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [plant, setPlant] = useState("ALL"),
    [direction, setDirection] = useState<Direction | "both">("both");
  const isAdmin = state.actor.isAdmin;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <ShieldCheck size={19} /> Notification recipients
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Notification recipients section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            Who receives weight-exception e-mail notifications, maintained
            per site and delivery direction. Add up to {MAX_RECIPIENTS_PER_SITE} recipients per site;
            matching recipients receive the email. Separate from sign-in accounts.
          </p>
          <div className="supervisor-list">
            {state.supervisors.map((s) => (
              <div key={s.email}>
                <div>
                  <strong>{s.name}</strong>
                  <p>{s.email}</p>
                  <span>
                    {s.plant === "ALL" ? "All sites" : s.plant}  -  {s.direction}
                  </span>
                </div>
                {isAdmin && (
                  <button
                    className="icon-button"
                    aria-label={"Remove " + s.name}
                    onClick={() =>
                      void run(
                        { kind: "remove_recipient", email: s.email },
                        "Recipient removed",
                      )
                    }
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {isAdmin && (
            <div className="add-person">
              <div className="form-grid">
                <label>
                  Name
                  <input
                    value={name}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  Email
                  <input
                    type="email"
                    value={email}
                    maxLength={200}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label>
                  Site
                  <Pick
                    value={plant}
                    onChange={setPlant}
                    label="Recipient site"
                    className="full-width"
                  >
                    <SelectItem value="ALL">All sites</SelectItem>
                    {state.sites.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </Pick>
                </label>
                <label>
                  Direction
                  <Pick
                    value={direction}
                    onChange={(v) => setDirection(v as Direction | "both")}
                    label="Recipient delivery direction"
                    className="full-width"
                  >
                    <SelectItem value="both">Inbound & outbound</SelectItem>
                    <SelectItem value="inbound">Inbound only</SelectItem>
                    <SelectItem value="outbound">Outbound only</SelectItem>
                  </Pick>
                </label>
              </div>
              <button
                className="btn btn-outline"
                disabled={
                  state.supervisors.filter((x) => x.plant === plant).length >= MAX_RECIPIENTS_PER_SITE ||
                  !name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
                }
                onClick={async () => {
                  if (
                    await run(
                      {
                        kind: "add_recipient",
                        email: email.trim().toLowerCase(),
                        name: name.trim(),
                        recipientPlant: plant,
                        recipientDirection: direction,
                      },
                      "Recipient added",
                    )
                  ) {
                    setName("");
                    setEmail("");
                    setPlant("ALL");
                    setDirection("both");
                  }
                }}
              >
                Add recipient
              </button>
              <p className="capture-note">
                {state.supervisors.length} recipient{state.supervisors.length !== 1 ? "s" : ""} configured (max {MAX_RECIPIENTS_PER_SITE} per site). Added
                recipients are notified for matching site and direction; this
                does not create a sign-in account.
              </p>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
type ScaleDeviceMapping = { deviceId: string; plant: string };
function ScaleDevicesPanel({ isAdmin, sites }: { isAdmin: boolean; sites: { id: string; label: string }[] }) {
  const [devices, setDevices] = useState<ScaleDeviceMapping[] | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [deviceId, setDeviceId] = useState(""),
    [plant, setPlant] = useState("");
  const selectedPlant = plant || (sites[0]?.id ?? "");
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/scale-devices", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) setError(data.error || "Unable to load scale devices.");
        else setDevices(data.devices);
      } catch {
        if (active) setError("Unable to load scale devices.");
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin]);
  async function send(input: Input, success: string) {
    setSaving(true);
    try {
      const res = await fetch("/api/scale-devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Unable to save. Please try again.");
        return false;
      }
      setDevices(data.devices);
      toast.success(success);
      return true;
    } catch {
      toast.error("Unable to save. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  if (!isAdmin) return null;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <Settings2 size={19} /> Scale devices
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Scale devices section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            Which site each weighbridge device belongs to. Used when a device
            sends a reading without a plant code.
          </p>
          {error && <p className="form-error">{error}</p>}
          <div className="supervisor-list">
            {devices?.map((d) => (
              <div key={d.deviceId}>
                <div>
                  <strong>{d.deviceId}</strong>
                  <span>{sites.find((s) => s.id === d.plant)?.label ?? d.plant}</span>
                </div>
                <button
                  className="icon-button"
                  aria-label={"Remove " + d.deviceId}
                  disabled={saving}
                  onClick={() => void send({ kind: "remove", deviceId: d.deviceId }, "Scale device removed")}
                >
                  <X size={17} />
                </button>
              </div>
            ))}
          </div>
          <div className="add-person">
            <div className="form-grid">
              <label>
                Device ID
                <input
                  value={deviceId}
                  maxLength={100}
                  placeholder="e.g. SCALE-PAG-01"
                  onChange={(e) => setDeviceId(e.target.value)}
                />
              </label>
              <label>
                Site
                <Pick value={selectedPlant} onChange={setPlant} label="Scale device site" className="full-width">
                  {sites.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </Pick>
              </label>
            </div>
            <button
              className="btn btn-outline"
              disabled={saving || !deviceId.trim() || !selectedPlant}
              onClick={async () => {
                if (await send({ kind: "save", deviceId: deviceId.trim(), plant: selectedPlant }, "Scale device saved"))
                  setDeviceId("");
              }}
            >
              Save device
            </button>
            <p className="capture-note">Saving an existing device ID changes its site.</p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
type LoginHistoryEvent = {
  email: string;
  name: string;
  role: Role;
  plant: PlantScope;
  direction: string;
  at: string;
};

function LoginActivityPanel({ isAdmin }: { isAdmin: boolean }) {
  const [events, setEvents] = useState<LoginHistoryEvent[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void fetch("/api/login-history", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load login activity.");
        if (active) setEvents(data.events);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Unable to load login activity.");
      });
    return () => {
      active = false;
    };
  }, [isAdmin]);
  if (!isAdmin) return null;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <div>
            <h2><Clock3 size={19} /> Login activity</h2>
            <p className="small-description">Recent successful sign-ins, newest first.</p>
          </div>
          <CollapsibleTrigger className="icon-button" aria-label="Toggle Login activity section">
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <p className="small-description">
            The history keeps the latest 500 successful sign-ins. User ID is the account email.
          </p>
          {error ? (
            <p className="form-error">{error}</p>
          ) : events === null ? (
            <p className="small-description">Loading login activity...</p>
          ) : events.length === 0 ? (
            <p className="small-description">No successful sign-ins have been recorded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Role / site</TableHead>
                  <TableHead>Login time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((event, index) => (
                  <TableRow key={event.at + event.email + index}>
                    <TableCell>{event.email}</TableCell>
                    <TableCell>{event.name}</TableCell>
                    <TableCell>{event.role} / {event.plant} / {event.direction}</TableCell>
                    <TableCell>{new Date(event.at).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
function UsersPanel({ isAdmin, sites }: { isAdmin: boolean; sites: { id: string; label: string }[] }) {
  const [users, setUsers] = useState<PublicUserRecord[] | null>(null),
    [usersRevision, setUsersRevision] = useState(0),
    [usersError, setUsersError] = useState(""),
    [usersBusy, setUsersBusy] = useState(false),
    [mailerReady, setMailerReady] = useState(false);
  const [newUser, setNewUser] = useState({
    email: "",
    name: "",
    password: "",
    role: "operator" as Role,
    plant: "" as PlantScope,
    direction: "both" as Direction | "return" | "both",
  });
  const [resetTarget, setResetTarget] = useState(""),
    [resetPassword, setResetPassword] = useState("");
  const [editingUser, setEditingUser] = useState<{
    email: string;
    role: Role;
    plant: PlantScope;
    direction: Direction | "return" | "both";
  } | null>(null);
  useEffect(() => {
    if (sites.length) setNewUser((u) => ({ ...u, plant: u.plant || sites[0].id }));
  }, [sites]);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/users", { cache: "no-store" });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setUsersError(data.error || "Unable to load users.");
          return;
        }
        setUsers(data.users);
        setUsersRevision(data.revision);
        setMailerReady(!!data.mailerConfigured);
      } catch {
        if (active) setUsersError("Unable to load users.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function send(input: Input) {
    setUsersBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: usersRevision, ...input }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return null;
      }
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Unable to save. Please try again.");
        return null;
      }
      setUsers(data.users);
      setUsersRevision(data.revision);
      setMailerReady(!!data.mailerConfigured);
      return data as { emailSent: boolean; emailError?: string };
    } catch {
      toast.error("Unable to save. Please try again.");
      return null;
    } finally {
      setUsersBusy(false);
    }
  }
  function notifyEmailOutcome(result: { emailSent: boolean; emailError?: string }) {
    if (result.emailSent) toast.success("Credentials email sent to the user");
    else
      toast.warning(
        "Saved, but the credentials email was not sent" +
          (result.emailError ? ": " + result.emailError : "") +
          ". Share the password with the user directly.",
      );
  }
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <UserCircle size={19} /> Manage users
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Manage users section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
      <p className="small-description">
        Create sign-in accounts for operators and supervisors. Each account is
        scoped to one site and delivery direction; administrators see and
        manage every site.
      </p>
      {usersError && <p className="form-error">{usersError}</p>}
      {users && (
        <div className="supervisor-list">
          {users.map((u) => (
            <div key={u.email}>
              <div>
                <strong>
                  {u.name}
                  {!u.active && "  -  deactivated"}
                </strong>
                <p>{u.email}</p>
                <span>
                  {u.role}  -  {u.plant === "ALL" ? "All sites" : (sites.find((s) => s.id === u.plant)?.label ?? u.plant)}  - {" "}
                  {u.direction === "return" ? "Return Delivery only" : u.direction === "both" ? "All" : u.direction}
                </span>
              </div>
              {isAdmin &&
                (editingUser?.email === u.email ? (
                  <div className="user-row-actions user-access-editor">
                    <label>
                      Role
                      <Pick
                        value={editingUser.role}
                        onChange={(value) =>
                          setEditingUser({
                            ...editingUser,
                            role: value as Role,
                            plant:
                              value === "admin"
                                ? "ALL"
                                : editingUser.plant === "ALL"
                                  ? "PAG"
                                  : editingUser.plant,
                          })
                        }
                        label={"Role for " + u.name}
                      >
                        <SelectItem value="admin">Administrator</SelectItem>
                        <SelectItem value="supervisor">Supervisor</SelectItem>
                        <SelectItem value="operator">Operator</SelectItem>
                        <SelectItem value="planner">Planner</SelectItem>
                        <SelectItem value="guard">Guard</SelectItem>
                      </Pick>
                    </label>
                    {editingUser.role !== "admin" && (
                      <label>
                        Site
                        <Pick
                          value={editingUser.plant}
                          onChange={(value) =>
                            setEditingUser({
                              ...editingUser,
                              plant: value as PlantScope,
                            })
                          }
                          label={"Site for " + u.name}
                        >
                          {sites.map((option) => (
                            <SelectItem key={option.id} value={option.id}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </Pick>
                      </label>
                    )}
                    <label>
                      Direction
                      <Pick
                        value={editingUser.direction}
                        onChange={(value) =>
                          setEditingUser({
                            ...editingUser,
                            direction: value as Direction | "return" | "both",
                          })
                        }
                        label={"Direction for " + u.name}
                      >
                        <SelectItem value="both">All</SelectItem>
                        <SelectItem value="inbound">Inbound only</SelectItem>
                        <SelectItem value="outbound">Outbound only</SelectItem>
                        <SelectItem value="return">Return Delivery only</SelectItem>
                      </Pick>
                    </label>
                    <button
                      className="icon-button"
                      aria-label={"Save access for " + u.name}
                      disabled={usersBusy}
                      onClick={async () => {
                        const saved = await send({
                          kind: "update_access",
                          ...editingUser,
                        });
                        if (saved) {
                          toast.success(
                            "User access updated. The change takes effect immediately; ask them to refresh the app.",
                          );
                          setEditingUser(null);
                        }
                      }}
                    >
                      <Check size={16} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="Cancel access changes"
                      disabled={usersBusy}
                      onClick={() => setEditingUser(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ) : resetTarget === u.email ? (
                  <div className="user-row-actions">
                    <input
                      type="password"
                      placeholder="New password"
                      value={resetPassword}
                      maxLength={200}
                      onChange={(e) => setResetPassword(e.target.value)}
                    />
                    <button
                      className="icon-button"
                      aria-label={"Confirm new password for " + u.name}
                      disabled={usersBusy || resetPassword.length < 8}
                      onClick={async () => {
                        const result = await send({
                          kind: "reset_password",
                          email: u.email,
                          password: resetPassword,
                        });
                        if (result) {
                          notifyEmailOutcome(result);
                          setResetTarget("");
                          setResetPassword("");
                        }
                      }}
                    >
                      <Check size={16} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="Cancel password reset"
                      onClick={() => {
                        setResetTarget("");
                        setResetPassword("");
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="user-row-actions">
                    <button
                      className="text-button"
                      disabled={usersBusy}
                      onClick={() => setEditingUser({ email: u.email, role: u.role, plant: u.plant, direction: u.direction })}
                    >
                      Change access
                    </button>
                    <button
                      className="text-button"
                      onClick={() => {
                        setResetTarget(u.email);
                        setResetPassword("");
                      }}
                    >
                      Reset password
                    </button>
                    <button
                      className="icon-button"
                      aria-label={
                        (u.active ? "Deactivate " : "Activate ") + u.name
                      }
                      disabled={usersBusy}
                      onClick={async () => {
                        if (
                          await send({
                            kind: "set_active",
                            email: u.email,
                            active: !u.active,
                          })
                        )
                          toast.success(
                            u.active ? "User deactivated" : "User activated",
                          );
                      }}
                    >
                      {u.active ? <X size={17} /> : <Check size={17} />}
                    </button>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
      {isAdmin && (
        <div className="add-person">
          <div className="form-grid">
            <label>
              Name
              <input
                value={newUser.name}
                maxLength={100}
                onChange={(e) =>
                  setNewUser({ ...newUser, name: e.target.value })
                }
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={newUser.email}
                maxLength={200}
                onChange={(e) =>
                  setNewUser({ ...newUser, email: e.target.value })
                }
              />
            </label>
            <label>
              Temporary password
              <input
                type="password"
                value={newUser.password}
                maxLength={200}
                onChange={(e) =>
                  setNewUser({ ...newUser, password: e.target.value })
                }
              />
            </label>
            <label>
              Role
              <Pick
                value={newUser.role}
                onChange={(role) =>
                  setNewUser({ ...newUser, role: role as Role })
                }
                label="New user role"
                className="full-width"
              >
                <SelectItem value="admin">Administrator</SelectItem>
                <SelectItem value="supervisor">Supervisor</SelectItem>
                <SelectItem value="operator">Operator</SelectItem>
                <SelectItem value="planner">Planner</SelectItem>
                <SelectItem value="guard">Guard</SelectItem>
              </Pick>
            </label>
            {newUser.role !== "admin" && (
              <label>
                Site
                <Pick
                  value={newUser.plant}
                  onChange={(plant) =>
                    setNewUser({ ...newUser, plant: plant as PlantScope })
                  }
                  label="New user site"
                  className="full-width"
                >
                  {sites.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </Pick>
              </label>
            )}
            <label>
              Direction
              <Pick
                value={newUser.direction}
                onChange={(direction) =>
                  setNewUser({
                    ...newUser,
                    direction: direction as Direction | "return" | "both",
                  })
                }
                label="New user delivery direction"
                className="full-width"
              >
                <SelectItem value="both">All</SelectItem>
                <SelectItem value="inbound">Inbound only</SelectItem>
                <SelectItem value="outbound">Outbound only</SelectItem>
                <SelectItem value="return">Return Delivery only</SelectItem>
              </Pick>
            </label>
          </div>
          <button
            className="btn btn-outline"
            disabled={
              usersBusy ||
              !newUser.name.trim() ||
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newUser.email) ||
              newUser.password.length < 8
            }
            onClick={async () => {
              const result = await send({
                kind: "create",
                email: newUser.email.trim().toLowerCase(),
                name: newUser.name.trim(),
                password: newUser.password,
                role: newUser.role,
                plant: newUser.role === "admin" ? "ALL" : newUser.plant,
                direction: newUser.direction,
              });
              if (result) {
                notifyEmailOutcome(result);
                setNewUser({
                  email: "",
                  name: "",
                  password: "",
                  role: "operator",
                  plant: sites[0]?.id ?? "",
                  direction: "both",
                });
              }
            }}
          >
            Create user
          </button>
          <p className="capture-note">
            The new account can sign in immediately with this password.
            {mailerReady
              ? " A credentials email is sent to the address above."
              : " SMTP is not configured, so no email is sent — share the password with them directly."}
          </p>
        </div>
      )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
function SmtpPanel({ isAdmin }: { isAdmin: boolean }) {
  const [loaded, setLoaded] = useState(false),
    [revision, setRevision] = useState(0),
    [configured, setConfigured] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    host: "",
    port: 587,
    user: "",
    password: "",
    from: "",
    secure: false,
    allowSelfSigned: false,
  });
  const [testTo, setTestTo] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/smtp", { cache: "no-store" });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(data.error || "Unable to load SMTP settings.");
          return;
        }
        setRevision(data.revision);
        setConfigured(!!data.settings);
        if (data.settings)
          setForm({
            host: data.settings.host,
            port: data.settings.port,
            user: data.settings.user,
            password: "",
            from: data.settings.from,
            secure: data.settings.secure,
            allowSelfSigned: data.settings.allowSelfSigned,
          });
        setLoaded(true);
      } catch {
        if (active) setError("Unable to load SMTP settings.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function send(input: Input) {
    setBusy(true);
    try {
      const res = await fetch("/api/smtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.kind === "test" ? input : { revision, ...input }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return null;
      }
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Unable to save. Please try again.");
        return null;
      }
      if (typeof data.revision === "number") setRevision(data.revision);
      if ("settings" in data) {
        setConfigured(!!data.settings);
        if (data.settings) setForm((f) => ({ ...f, password: "" }));
      }
      return data;
    } catch {
      toast.error("Unable to save. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  if (!isAdmin) return null;
  return (
    <section className="settings-card">
      <Collapsible>
        <div className="aside-heading">
          <h2>
            <Mail size={19} /> Manage SMTP
          </h2>
          <CollapsibleTrigger
            className="icon-button"
            aria-label="Toggle Manage SMTP section"
          >
            <ChevronDown size={18} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
      <p className="small-description">
        Used for account-credential emails (new users and password resets)
        sent from Manage users above, and for weight-exception notifications
        once "Enable email sending" is turned on in the Email notifications
        card below. Settings saved here override the SMTP_* environment
        variables.
      </p>
      {error && <p className="form-error">{error}</p>}
      {loaded && (
        <>
          <div className="form-grid">
            <label>
              Host
              <input
                value={form.host}
                maxLength={200}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
            </label>
            <label>
              Port
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) =>
                  setForm({ ...form, port: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Username
              <input
                value={form.user}
                maxLength={200}
                onChange={(e) => setForm({ ...form, user: e.target.value })}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                placeholder={configured ? "Unchanged" : ""}
                value={form.password}
                maxLength={200}
                onChange={(e) =>
                  setForm({ ...form, password: e.target.value })
                }
              />
            </label>
            <label>
              From address
              <input
                value={form.from}
                maxLength={200}
                onChange={(e) => setForm({ ...form, from: e.target.value })}
              />
            </label>
            <div className="aside-heading">
              <span>Use TLS (typically port 465)</span>
              <Switch
                aria-label="Use TLS"
                checked={form.secure}
                onCheckedChange={(secure) => setForm({ ...form, secure })}
              />
            </div>
            <div className="aside-heading">
              <div>
                <span>Allow self-signed certificate</span>
                <p className="small-description">
                  Only needed for internal mail relays that don&apos;t have a
                  certificate from a public authority.
                </p>
              </div>
              <Switch
                aria-label="Allow self-signed certificate"
                checked={form.allowSelfSigned}
                onCheckedChange={(allowSelfSigned) =>
                  setForm({ ...form, allowSelfSigned })
                }
              />
            </div>
          </div>
          <div className="settings-actions">
            {configured && (
              <button
                className="btn btn-outline"
                disabled={busy}
                onClick={async () => {
                  if (await send({ kind: "clear" })) toast.success("SMTP settings cleared");
                }}
              >
                Clear
              </button>
            )}
            <button
              className="btn btn-primary"
              disabled={
                busy ||
                !form.host.trim() ||
                !form.user.trim() ||
                !form.from.trim() ||
                (!configured && !form.password)
              }
              onClick={async () => {
                if (
                  await send({
                    kind: "save",
                    host: form.host.trim(),
                    port: form.port,
                    user: form.user.trim(),
                    ...(form.password ? { password: form.password } : {}),
                    from: form.from.trim(),
                    secure: form.secure,
                    allowSelfSigned: form.allowSelfSigned,
                  })
                )
                  toast.success("SMTP settings saved");
              }}
            >
              Save SMTP settings
            </button>
          </div>
          <div className="form-grid">
            <label>
              Send a test email to
              <input
                type="email"
                value={testTo}
                maxLength={200}
                onChange={(e) => setTestTo(e.target.value)}
              />
            </label>
          </div>
          <button
            className="btn btn-outline"
            disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testTo)}
            onClick={async () => {
              if (await send({ kind: "test", to: testTo }))
                toast.success("Test email sent to " + testTo);
            }}
          >
            <Mail size={15} /> Send test email
          </button>
        </>
      )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}


