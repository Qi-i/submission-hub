import { chromium } from 'playwright'

// The existing fixtures remain the default. Local worktrees may use a free
// port and an installed Chrome without downloading another browser.
export const baseUrl = new URL('/tests/visual/index.html',
  process.env.VISUAL_AUDIT_ORIGIN || 'http://127.0.0.1:4174').href
export const launchBrowser = () => chromium.launch({
  headless: true,
  ...(process.env.VISUAL_BROWSER_EXECUTABLE
    ? { executablePath: process.env.VISUAL_BROWSER_EXECUTABLE }
    : {}),
})
