import { readLimitedBody } from "@/lib/roleplay-request";
import { MAX_PROGRESS_BYTES, parseSave, read, save } from "@/server/accounts";
import { requireLearner } from "@/server/auth";
import { answer, Problem, reply } from "@/server/problem";

export const dynamic = "force-dynamic";

/** `?known=bengali.3,spanish.1` names the revisions the device already has. */
export const GET = (request: Request) =>
  answer(async () => {
    const learner = await requireLearner(request);
    const known = Object.fromEntries(
      (new URL(request.url).searchParams.get("known") ?? "")
        .split(",", 50)
        .map((item) => item.split("."))
        .map(([course, revision]) => [course, Number(revision)]),
    );

    return reply(await read(learner.id, known));
  });

export const PUT = (request: Request) =>
  answer(async () => {
    const learner = await requireLearner(request);
    // Read to the end even when it is too large, or the browser only sees a
    // dropped connection. Vercel itself stops anything over 4.5 MB.
    const text = await readLimitedBody(request, 5_000_000);

    if (text === undefined || Buffer.byteLength(text) > MAX_PROGRESS_BYTES) {
      throw new Problem(413, "too_large", "Your progress is too large to save to your account.");
    }

    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = null;
    }

    const wanted = parseSave(value);

    if (!wanted) {
      throw new Problem(400, "invalid", "That progress could not be read. Reload Bhalo and try again.");
    }

    return reply(await save(learner.id, wanted));
  });
