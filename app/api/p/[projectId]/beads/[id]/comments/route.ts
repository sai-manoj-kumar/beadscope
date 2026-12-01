import { getStore } from "@/lib/store";
import { getConfig } from "@/lib/config";
import { addCommentSchema } from "@/lib/schema";
import { ok, fail } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ projectId: string; id: string }> }) {
  try {
    const { projectId, id } = await params;
    const store = await getStore(projectId);
    const cfg = getConfig();
    const { text } = addCommentSchema.parse(await req.json());
    const current = await store.get(id);
    let bead = await store.addComment(id, text, cfg.humanActor);
    if (current?.issue_type === "gate" && current.await_type === "human" && (current.labels ?? []).includes("rejected")) {
      bead = await store.removeLabel(id, "rejected", cfg.humanActor);
    }
    return ok(bead);
  } catch (e) {
    return fail(e);
  }
}
