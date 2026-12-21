import { getConfig, saveConfig, saveProjectGroups } from "@/lib/config";
import { resetStore } from "@/lib/store";
import { ok, fail } from "@/lib/api";
import { z } from "zod";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  humanActor: z.string().optional(),
  humanAllowlist: z.array(z.string()).optional(),
  agents: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().max(200),
        enabled: z.boolean(),
        emoji: z.string().max(16).optional(),
        color: z.string().max(16).optional(),
      }),
    )
    .max(50)
    .optional(),
  pollIntervalMs: z.number().int().min(1000).max(300000).optional(),
  gamification: z.boolean().optional(),
  hideDemo: z.boolean().optional(),
  projectGroups: z.array(z.object({ id: z.string().min(1).max(64), name: z.string().trim().min(1).max(80) })).max(100).optional(),
});

export async function GET() {
  return ok(getConfig());
}

export async function PUT(req: Request) {
  try {
    const patch = patchSchema.parse(await req.json());
    const { projectGroups, ...settings } = patch;
    const next = saveConfig(settings);
    if (projectGroups) next.projectGroups = saveProjectGroups(projectGroups);
    // Actor changes affect write attribution; drop cached stores so the next
    // write picks up the new value.
    resetStore();
    return ok(next);
  } catch (e) {
    return fail(e);
  }
}
