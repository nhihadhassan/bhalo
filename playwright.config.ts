import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3217);
const origin = `http://localhost:${PORT}`;

/** Whole journeys against a production build, which is what goes offline. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  // No retries: a journey that only sometimes works is a finding.
  retries: 0,
  reporter: process.env.CI ? "line" : "list",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: { baseURL: origin, actionTimeout: 10_000, trace: "retain-on-failure" },
  // The paths let a computer use browsers it already has.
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
    command: `npm run build && npx next start --port ${PORT}`,
    url: `${origin}/lessons`,
    // Never test some other app that happens to hold this port.
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1",
    timeout: 300_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});
