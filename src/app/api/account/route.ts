import { join, remove } from "@/server/accounts";
import { requireLearner } from "@/server/auth";
import { answer, Problem, reply } from "@/server/problem";

export const dynamic = "force-dynamic";

/** Deleting asks for a password or a code again unless it was this recent. */
const PROOF_MINUTES = 10;

export const POST = (request: Request) =>
  answer(async () => reply(await join((await requireLearner(request)).id)));

export const DELETE = (request: Request) =>
  answer(async () => {
    const learner = await requireLearner(request);

    if (learner.provedMinutesAgo >= PROOF_MINUTES) {
      // The shape Clerk's page code looks for before it asks.
      throw new Problem(403, "prove", "Confirm it is you first.", {
        clerk_error: {
          type: "forbidden",
          reason: "reverification-error",
          metadata: { reverification: { level: "first_factor", afterMinutes: PROOF_MINUTES } },
        },
      });
    }

    await remove(learner.id);
    return reply({ deleted: true });
  });
