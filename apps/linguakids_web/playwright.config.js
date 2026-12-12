import {defineConfig, devices} from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
const chromium = {channel:process.env.LINGUAKIDS_BROWSER || undefined};

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.js",
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  projects: [
    {name:"desktop", use:{...devices["Desktop Chrome"], ...chromium}},
    {name:"android", use:{...devices["Pixel 7"], ...chromium}},
    {name:"ios", use:{...devices["iPhone 13"]}},
  ],
  webServer: {
    command: "vite build --mode preview --outDir .playwright-build && vite preview --outDir .playwright-build --host 127.0.0.1 --port 4173 --strictPort",
    url: baseURL,
    timeout: 120_000,
  },
});
