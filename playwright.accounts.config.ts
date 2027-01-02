import { generateKeyPairSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { ORIGIN, PORT, PUBLISHABLE_KEY, publicKeyOf } from "./e2e-accounts/clerk";

// The config is read again in each worker, which inherits the first one's key.
process.env.TEST_CLERK_PRIVATE_KEY ??= generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

/** Accounts from sign-in to deletion, with a real database and a stand-in for Clerk. */
export default defineConfig({
  testDir: "./e2e-accounts",
  // One database, and a limit on how many people fit in it.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? "line" : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: ORIGIN,
    actionTimeout: 10_000,
    trace: "retain-on-failure",
    // The offline copy has its own tests, and would hide requests from these.
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
      },
    },
    {
      name: "phone",
      use: {
        ...devices["iPhone 14"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_WEBKIT_PATH },
      },
    },
  ],
  webServer: {
    command: `${process.env.ACCOUNTS_ALREADY_BUILT === "1" ? "" : "npm run build && "}npx next start --port ${PORT}`,
    url: `${ORIGIN}/account`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      CLERK_JWT_KEY: publicKeyOf(process.env.TEST_CLERK_PRIVATE_KEY),
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
    },
  },
});
