/**
 * The offline precache list is generated from the build output.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { buildPrecacheUrls } from "./build-precache.mjs";

test("precache covers pages and assets, and skips internal routes", () => {
  const urls: string[] = buildPrecacheUrls(
    ["/", "/_not-found", "/robots.txt", "/practice/bn-en-s01-u01-l1"],
    ["chunks/app/practice/[lessonId]/page-1.js"],
  );

  assert.ok(urls.includes("/"));
  assert.ok(urls.includes("/practice/bn-en-s01-u01-l1"));
  assert.ok(
    urls.includes("/_next/static/chunks/app/practice/%5BlessonId%5D/page-1.js"),
  );
  assert.ok(!urls.includes("/_not-found"));
  assert.ok(!urls.includes("/robots.txt"));
});

test("every public file in the precache exists", () => {
  const urls: string[] = buildPrecacheUrls([], []);

  for (const url of urls) {
    assert.ok(existsSync(`public${url}`), `missing public${url}`);
  }
});
