import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsWorkAt, CLERK_KEY, clerkHost } from "@/lib/account-config";
import { contentSecurityPolicy } from "@/lib/content-security-policy";

test("Clerk's address is read from a real public key, and from nothing else", () => {
  assert.equal(clerkHost(`pk_live_${btoa("clerk.example.com$")}`), "clerk.example.com");

  for (const wrong of [
    "",
    "pk_live_",
    "pk_live_***",
    `sk_live_${btoa("clerk.example.com$")}`,
    `pk_live_${btoa("clerk.example.com")}`,
    // This ends up in the page's content rules, so it must not add to them.
    `pk_live_${btoa("clerk.example.com; script-src *$")}`,
  ]) {
    assert.equal(clerkHost(wrong), null, wrong);
  }
});

test("accounts are off without a key", () => {
  assert.equal(CLERK_KEY, null);
  assert.equal(accountsWorkAt("https://bhalo.nhihadhassan.ca"), false);
});

test("pages may reach Clerk only when accounts are on", () => {
  const off = contentSecurityPolicy(false);

  assert.doesNotMatch(off, /https:|null/);
  assert.match(off, /frame-src 'none'/);
  assert.match(contentSecurityPolicy(false, "clerk.example.com"), /script-src [^;]*https:\/\/clerk\.example\.com /);
});
