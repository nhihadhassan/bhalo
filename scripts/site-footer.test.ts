/**
 * The footer credits the maker without interrupting anyone's learning.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteFooter, showsSiteFooter } from "@/components/layout/site-footer";

test("footer shows on the course picker, Progress and Settings only", () => {
  for (const path of ["/", "/progress", "/settings"]) {
    assert.ok(showsSiteFooter(path), path);
  }

  for (const path of [
    "/lessons",
    "/practice",
    "/practice/bn-en-s01-u01-l1",
    "/placement",
    "/review",
    "/roleplay",
    "/strengthen",
    "/unit-review/bn-en-s01-u01",
    "/vocabulary",
    "/music/any-song",
  ]) {
    assert.ok(!showsSiteFooter(path), path);
  }
});

test("footer credits the maker first, then every other project", () => {
  const html = renderToStaticMarkup(createElement(SiteFooter));
  const links = [...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)</g)].map(
    ([, href, label]) => [href, label],
  );

  assert.deepEqual(links, [
    ["https://www.nhihadhassan.ca", "Made by Nhihad Hassan, Toronto photographer"],
    ["https://reeltalk.nhihadhassan.ca", "Reel Talk, film diary"],
    ["https://geomaster.nhihadhassan.ca", "GeoMaster, geography game"],
    ["https://encore.nhihadhassan.ca", "Encore, concert journal"],
    ["https://fairshare.nhihadhassan.ca", "FairShare, shared expenses"],
    ["https://budgetbuddy.nhihadhassan.ca", "BudgetBuddy, spending tracker"],
  ]);
  assert.match(html, /<span aria-current="true"[^>]*>Bhalo, language lessons</);
});
