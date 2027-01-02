/**
 * What the offline copy may keep. Anyone who uses the browser next can read
 * it, so replies about one person must never end up there.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const ORIGIN = "https://bhalo.test";

type Reply = { status?: number; cacheControl?: string; redirected?: boolean };

/** Runs public/sw.js, asks it for one address, and reports what it did. */
async function ask(
  path: string,
  reply: Reply = {},
  init: { mode?: string; headers?: Record<string, string>; method?: string } = {},
) {
  const kept: string[] = [];
  const handlers: Record<string, (event: unknown) => void> = {};
  const cache = {
    add: async () => {},
    match: async () => undefined,
    put: async (key: string | { url: string }) => {
      kept.push(typeof key === "string" ? key : key.url);
    },
  };
  const response = {
    ok: (reply.status ?? 200) < 400,
    redirected: reply.redirected ?? false,
    headers: new Headers(
      reply.cacheControl ? { "cache-control": reply.cacheControl } : {},
    ),
    clone: () => response,
  };

  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    Response,
    importScripts: () => {},
    caches: { open: async () => cache },
    fetch: async () => response,
    self: {
      location: { origin: ORIGIN },
      addEventListener: (name: string, handler: (event: unknown) => void) => {
        handlers[name] = handler;
      },
    },
  });

  let answer: Promise<unknown> | undefined;
  handlers.fetch({
    request: {
      url: new URL(path, ORIGIN).href,
      method: init.method ?? "GET",
      mode: init.mode ?? "cors",
      headers: new Headers(init.headers),
    },
    respondWith: (value: Promise<unknown>) => {
      answer = value;
    },
  });
  await answer;

  return { handled: answer !== undefined, kept };
}

test("public pages and files are kept for offline use", async () => {
  const page = await ask(
    "/practice/bn-en-s01-u01-l1",
    { cacheControl: "s-maxage=31536000" },
    { mode: "navigate" },
  );
  const script = await ask("/_next/static/chunks/main.js", {
    cacheControl: "public, max-age=31536000, immutable",
  });

  assert.deepEqual(page.kept, [`${ORIGIN}/practice/bn-en-s01-u01-l1`]);
  assert.deepEqual(script.kept, [`${ORIGIN}/_next/static/chunks/main.js`]);
});

test("the app's own API is left to the network", async () => {
  assert.deepEqual(await ask("/api/progress"), { handled: false, kept: [] });
});

test("private replies are never kept, whatever the address", async () => {
  for (const cacheControl of [
    "private, no-cache, no-store, max-age=0, must-revalidate",
    "no-store",
    "Private",
  ]) {
    for (const path of ["/account", "/_next/static/a.js", "/account?_rsc=1"]) {
      for (const mode of ["navigate", "cors"]) {
        const { kept } = await ask(path, { cacheControl }, { mode });
        assert.deepEqual(kept, [], `${path} (${mode}, ${cacheControl})`);
      }
    }
  }
});

test("signed, redirected and failed replies are not kept", async () => {
  const signed = await ask("/lessons", {}, { headers: { Authorization: "x" } });
  const redirected = await ask("/lessons", { redirected: true });
  const failed = await ask("/lessons", { status: 500 });

  assert.deepEqual([signed.kept, redirected.kept, failed.kept], [[], [], []]);
});

test("progress in an address never reaches the offline copy", async () => {
  const { kept } = await ask("/move-progress#secret", {}, { mode: "navigate" });

  assert.deepEqual(kept, [`${ORIGIN}/move-progress`]);
});
