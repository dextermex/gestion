import { defineConfig, devices } from "@playwright/test";

// Checks against the real throwaway Auth, PostgREST and app servers. SMS uses
// Supabase's local test-OTP fixture; mail stays in Mailpit.
//
//  - `api`: the routes, called with a session cookie the suite builds itself
//    (account.spec.ts). No browser.
//  - `chromium` and `iphone-webkit`: the same sign-up as a person does it, in
//    a real browser (funnel.spec.ts). A phone-sized WebKit is the closest a
//    Linux runner comes to iPhone Safari, where most sign-ups start.
export default defineConfig({
  testDir: "./signup",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  outputDir: "../test-results",
  use: { baseURL: "http://localhost:4321", actionTimeout: 20_000, navigationTimeout: 45_000, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "api", testMatch: /account\.spec\.ts/ },
    {
      name: "chromium",
      testMatch: /funnel\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        // A sandbox with a preinstalled Chromium points at it here; CI installs its own.
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } } : {}),
      },
    },
    { name: "iphone-webkit", testMatch: /funnel\.spec\.ts/, use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    command: "npx next start -H 127.0.0.1 -p 4321",
    url: "http://127.0.0.1:4321/inscription",
    cwd: "..",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
