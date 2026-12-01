import { getStore } from "@/lib/store";
import { getConfig, isReadOnly } from "@/lib/config";
import { ok, fail } from "@/lib/api";
import { z } from "zod";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ reason: z.string().trim().min(1).max(8000) });

/** Reject a human gate without resolving it: dependents stay blocked for agent follow-up. */
export async function POST(req: Request, { params }: { params: Promise<{ projectId: string; id: string }> }) {
  try {
    if (isReadOnly(req)) return ok({ error: "This project is read-only" }, 403);
    const { projectId, id } = await params;
    const store = await getStore(projectId);
    const gate = await store.get(id);
    if (!gate || gate.issue_type !== "gate" || gate.await_type !== "human" || gate.status === "closed") {
      return ok({ error: "Only an open human-approval gate can be rejected" }, 400);
    }
    const { reason } = bodySchema.parse(await req.json());
    const cfg = getConfig();
    await store.addComment(id, `feedback ${reason}`, cfg.humanActor);
    const bead = await store.update(id, { add_labels: ["rejected"] }, cfg.humanActor);
    return ok(bead);
  } catch (e) {
    return fail(e);
  }
}
