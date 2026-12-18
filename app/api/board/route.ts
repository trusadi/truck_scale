import { boardState, opsDb } from "@/lib/operations-store";
import { currentProcessStep, processFor, ticket, type Visit } from "@/lib/operations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function statusText(state: ReturnType<typeof boardState>, visit: Visit) {
  const progress = `${Math.min(visit.activeTicket + 1, visit.productTickets.length)} of ${visit.productTickets.length}`;
  const process = processFor(state, visit);
  const configured = process.steps.find(
    (step) => step.id === currentProcessStep(visit),
  )?.label;
  switch (visit.stage) {
    case "scheduled": return "Scheduled";
    case "waiting": return "Waiting in queue";
    case "called": return "Proceed to scale";
    case "held": return "On hold - contact gate";
    case "first_weigh": return configured ?? "Initial weighing";
    case "handling":
      return `${configured ?? (visit.direction === "inbound" ? "Unloading" : "Loading")} - product ${progress}`;
    case "second_weigh": return `Return to scale - product ${progress}`;
    case "approval": return configured ?? "Awaiting supervisor approval";
    case "cleared": return "Cleared - proceed to exit";
    case "rejected": return "Rejected - contact gate";
    case "cancelled": return "Rejected before check-in";
    case "completed": return "Completed";
  }
}

export async function GET() {
  const state = boardState(await opsDb());
  return Response.json(
    {
      revision: state.revision,
      sampleDate: state.sampleDate,
      companies: state.companyCodes,
      plants: state.sites.map((s) => ({ id: s.id, company: s.company, name: s.label, label: s.label })),
      updatedAt: new Date().toISOString(),
      visits: state.visits.map((visit) => ({
        id: visit.id,
        company: visit.company,
        plant: visit.plant,
        date: visit.date,
        scheduledTime: visit.time,
        direction: visit.direction,
        isReturn: visit.lines.some((l) => l.type === "RD"),
        plate: visit.plate || "To be assigned",
        queueTicket: ticket(visit),
        stage: visit.stage,
        status: statusText(state, visit),
        productProgress: {
          completed: visit.productTickets.filter((item) => item.result).length,
          total: visit.productTickets.length,
          current: Math.min(visit.activeTicket + 1, visit.productTickets.length),
        },
        updatedAt: visit.events.at(-1)?.at ?? state.createdAt,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
