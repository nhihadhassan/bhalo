export type ChatMessage = { role: "user" | "assistant"; content: string };
export type RoleplayBody = { messages: ChatMessage[]; scenario: string };

const MAX_MESSAGES = 24;
const MAX_MESSAGE_LENGTH = 1_000;
const MAX_SCENARIO_LENGTH = 120;
const MAX_TOTAL_CHARACTERS = 24_000;

/**
 * Read a request body, giving up as soon as it passes `maxBytes`. The declared
 * `Content-Length` can be absent or wrong, so the bytes themselves are counted.
 */
export async function readLimitedBody(
  request: Request,
  maxBytes: number,
): Promise<string | undefined> {
  const reader = request.body?.getReader();
  if (!reader) return "";

  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * A fixed-window limit per caller. It lives in one server instance's memory, so
 * on serverless hosting it slows abuse down rather than capping it.
 */
export function createRateLimiter(limit: number, windowMs: number) {
  const windows = new Map<string, { start: number; count: number }>();

  return function allow(key: string, now = Date.now()): boolean {
    for (const [other, window] of windows) {
      if (now - window.start >= windowMs) windows.delete(other);
    }

    const current = windows.get(key) ?? { start: now, count: 0 };
    current.count += 1;
    windows.set(key, current);
    return current.count <= limit;
  };
}

export function parseRoleplayBody(value: unknown): RoleplayBody | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;

  const candidate = value as { messages?: unknown; scenario?: unknown };
  const scenario = candidate.scenario ?? "ordering at a café";
  const messages = candidate.messages;

  if (
    typeof scenario !== "string" ||
    scenario.trim().length === 0 ||
    scenario.length > MAX_SCENARIO_LENGTH ||
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > MAX_MESSAGES
  ) {
    return;
  }

  let totalCharacters = scenario.length;
  const parsedMessages: ChatMessage[] = [];
  for (const message of messages) {
    if (
      !message ||
      typeof message !== "object" ||
      Array.isArray(message) ||
      !["user", "assistant"].includes((message as ChatMessage).role) ||
      typeof (message as ChatMessage).content !== "string" ||
      (message as ChatMessage).content.trim().length === 0 ||
      (message as ChatMessage).content.length > MAX_MESSAGE_LENGTH
    ) {
      return;
    }

    const parsed = message as ChatMessage;
    totalCharacters += parsed.content.length;
    if (totalCharacters > MAX_TOTAL_CHARACTERS) return;
    parsedMessages.push({ role: parsed.role, content: parsed.content });
  }

  return { messages: parsedMessages, scenario: scenario.trim() };
}
