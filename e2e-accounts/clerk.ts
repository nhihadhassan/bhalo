import { createPrivateKey, createPublicKey } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { SignJWT } from "jose";

/**
 * A stand-in for Clerk, so these tests need no outside service. Its passes are
 * signed with a key made for the test run, and Bhalo checks them for real.
 */
export const CLERK_HOST = "clerk.example.test";
export const PUBLISHABLE_KEY = `pk_test_${btoa(`${CLERK_HOST}$`)}`;
export const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3218);
export const ORIGIN = `http://localhost:${PORT}`;

const signingKey = () => createPrivateKey(process.env.TEST_CLERK_PRIVATE_KEY!);
export const publicKeyOf = (privateKey: string) =>
  createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();

export function pass(
  id: string,
  {
    claims = {},
    expires = "60s",
    issuer = `https://${CLERK_HOST}`,
    key = signingKey(),
  }: { issuer?: string; claims?: Record<string, unknown>; expires?: string | number; key?: ReturnType<typeof signingKey> } = {},
) {
  return new SignJWT({ sid: `sess_${id}`, azp: ORIGIN, fva: [0, -1], ...claims })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject(id)
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);
}

/** Runs in the page: just enough of Clerk for its React library to use. */
function fakeClerk() {
  type Person = { id: string; proved: number };
  const page = window as unknown as {
    learner: string;
    clerkPass: (id: string, proved: number) => Promise<string>;
    clerkDeleted: (id: string) => Promise<void>;
    Clerk: unknown;
    __internal_ClerkUICtor: unknown;
  };
  const KEY = "fake-clerk";
  const read = (): Person | null => JSON.parse(localStorage.getItem(KEY) ?? "null");
  const listeners = new Set<(state: unknown) => void>();

  const describe = () => {
    const person = read();
    const session = person && {
      id: `sess_${person.id}`,
      status: "active",
      user: null,
      lastActiveToken: { jwt: { claims: { sub: person.id, sid: `sess_${person.id}` } } },
      getToken: async () => {
        const now = read();
        return now ? page.clerkPass(now.id, now.proved) : null;
      },
    };
    const user = person && {
      id: person.id,
      primaryEmailAddress: { emailAddress: `${person.id}@example.test` },
      delete: async () => {
        await page.clerkDeleted(person.id);
        set(null);
      },
    };
    return { client: { sessions: [], signedInSessions: [] }, session, user, organization: null };
  };
  let latest = describe();
  const tell = () => {
    latest = describe();
    listeners.forEach((listener) => listener(latest));
  };
  const set = (person: Person | null) => {
    if (person) localStorage.setItem(KEY, JSON.stringify(person));
    else localStorage.removeItem(KEY);
    tell();
  };
  window.addEventListener("storage", (event) => event.key === KEY && tell());

  const clerk = {
    loaded: false,
    load: async () => void (clerk.loaded = true),
    addListener(listener: (state: unknown) => void) {
      listeners.add(listener);
      listener(latest);
      return () => listeners.delete(listener);
    },
    on: (name: string, listener: (status: string) => void) => name === "status" && listener("ready"),
    off: () => {},
    get __internal_lastEmittedResources() {
      return latest;
    },
    get client() {
      return latest.client;
    },
    get session() {
      return latest.session;
    },
    get user() {
      return latest.user;
    },
    mountSignIn(node: HTMLElement) {
      const button = document.createElement("button");
      button.textContent = "Test sign-in";
      button.onclick = () => set({ id: page.learner, proved: 0 });
      node.replaceChildren(button);
    },
    unmountSignIn: () => {},
    openUserProfile: () => {},
    __internal_openReverification(options: { afterVerification: () => void }) {
      const person = read()!;
      set({ ...person, proved: 0 });
      options.afterVerification();
    },
    signOut: async () => set(null),
    __unstable__updateProps: async () => {},
  };
  page.Clerk = clerk;
  page.__internal_ClerkUICtor = class {};
}

export type FakeClerk = { deleted: string[] };

/** Makes this browser sign in as `learner` when the sign-in button is pressed. */
export async function installFakeClerk(context: BrowserContext, learner: string): Promise<FakeClerk> {
  const seen: FakeClerk = { deleted: [] };

  await context.addInitScript((id) => {
    (window as unknown as { learner: string }).learner = id;
  }, learner);
  await context.exposeFunction("clerkPass", (id: string, proved: number) =>
    pass(id, { claims: { fva: [proved, -1] } }),
  );
  await context.exposeFunction("clerkDeleted", (id: string) => void seen.deleted.push(id));
  await context.route(`https://${CLERK_HOST}/**`, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: route.request().url().includes("clerk-js") ? `(${fakeClerk.toString()})()` : "",
    }),
  );

  return seen;
}
