import { fail } from "@/lib/actions";
import { bearerMatches, cronSecret, pushConfig } from "@/lib/push/config";
import { escalationMessage } from "@/lib/push/messages";
import { escalationsSchema } from "@/lib/push/schemas";
import { sendLocalized } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Called by the database (pg_cron → pg_net) when help calls have escalated. Takes the escalations nobody has
 * pushed yet — atomically, so two requests never push the same one — and pushes each to the floor.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = cronSecret();
  if (!secret || !pushConfig())
    return Response.json({ error: "not_configured" }, { status: 503 });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data, error } = await createAdminClient().rpc("take_escalations");
  if (error) {
    fail("take escalations", error);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  const escalations = escalationsSchema.safeParse(data);
  if (!escalations.success) {
    fail("parse escalations", { message: escalations.error.message });
    return Response.json({ error: "failed" }, { status: 500 });
  }

  // At most once: take_escalations() already marked these as pushed, so if this request dies before the
  // pushes go out they are not retried (the escalation is still on every staff screen). Better a missed
  // repeat alert than the same alert twice.
  const results = await Promise.all(
    escalations.data.map((escalation) =>
      sendLocalized(escalation.recipients, (lang) =>
        escalationMessage(lang, escalation),
      ),
    ),
  );
  const sent = results.reduce((total, result) => total + result.sent, 0);
  return Response.json({ calls: escalations.data.length, sent });
}
