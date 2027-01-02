/** A refusal written for the learner. The code is for the app. */
export class Problem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Never kept by browsers, the offline copy or anything in between. */
const HEADERS = { "Cache-Control": "private, no-store", Vary: "Authorization" };

export const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: HEADERS });

/** Runs a request, turning refusals into replies and hiding everything else. */
export async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Problem) {
      return reply({ error: error.message, code: error.code, ...error.details }, error.status);
    }

    // The kind of error only: messages can quote what was being saved.
    console.error(
      "[account]",
      error instanceof Error ? error.name : "unknown",
      (error as { code?: string } | null)?.code ?? "",
    );
    return reply({ error: "Bhalo could not reach your account. Try again soon.", code: "unavailable" }, 503);
  }
}
