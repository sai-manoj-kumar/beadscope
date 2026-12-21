import { removeProject, renameProject, setProjectGroup } from "@/lib/config";
import { resetStore } from "@/lib/store";
import { ok, fail } from "@/lib/api";
import { z } from "zod";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    removeProject(id);
    resetStore(id);
    return ok({ removed: id });
  } catch (e) {
    return fail(e);
  }
}

const renameSchema = z.object({ name: z.string().trim().min(1).optional(), groupId: z.string().nullable().optional() });

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { id } = await params;
    const { name, groupId } = renameSchema.parse(await req.json());
    const entry = name !== undefined ? renameProject(id, name) : setProjectGroup(id, groupId ?? null);
    if (!entry) return ok({ error: "not found" }, 404);
    return ok(entry);
  } catch (e) {
    return fail(e);
  }
}
