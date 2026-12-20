import type { BeautyDeps } from "../ports";
import { tr } from "../i18n";
import { enqueueMessage } from "./beauty-common";

export interface ReviewJobData { appointmentId: string }

/** beauty.review.request: after a completed visit. */
export async function processReviewRequest(deps: BeautyDeps, data: ReviewJobData): Promise<"queued" | "skipped"> {
  const appt = await deps.data.getAppointment(data.appointmentId);
  if (!appt || appt.status !== "completed") return "skipped";
  const client = await deps.data.getClient(appt.clientId);
  if (!client || client.optedOut) return "skipped"; // unsubscribed / preference none (TASK-760)
  const created = await enqueueMessage(deps, {
    tenantId: appt.tenantId, clientId: client.id, channel: client.channel, address: client.address,
    text: tr(client.language, "review.ask"),
    idempotencyKey: `review:${appt.id}`, kind: "review",
  });
  return created ? "queued" : "skipped";
}
