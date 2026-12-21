import { test, type Route } from '@playwright/test';
import { signIn } from './fixtures';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Baseline capture for the pixel-match work (docs/PIXEL_MATCH_PLAN.md). Renders each
 * page on the fake-auth stub server at the design's 1440×900 frame and writes a PNG
 * per page to screenshots/. Not an assertion test — a visual baseline. Pages without
 * stub data render their normal empty/error state, which still shows the shell and
 * page chrome; populate `api` below as each page is matched.
 *
 * Run: npx playwright test e2e/signed-in/screenshots.spec.ts --project signed-in
 */

const OUT = path.resolve(process.cwd(), 'screenshots');

// A 90-day Secure-Score-led snapshot series so the Trends charts have something to draw.
const trendsSeries = () => {
  const out = [];
  for (let d = 90; d >= 0; d -= 3) {
    const t = 90 - d; // 0..90 progression
    out.push({
      id: `s${d}`,
      capturedAt: new Date(Date.now() - d * 86_400_000).toISOString(),
      riskyUsersCount: Math.max(0, 8 - Math.round(t / 14)),
      mfaCoveragePct: Math.min(99, 82 + t / 9),
      nonCompliantDevicesCount: Math.max(2, 20 - Math.round(t / 7)),
      criticalAlertsCount: d > 20 ? 1 : 0,
      highAlertsCount: Math.max(0, 6 - Math.round(t / 20)),
      secureScorePct: Math.min(78, 54 + t / 3.8),
      complianceIssuesCount: Math.max(1, 9 - Math.round(t / 12)),
    });
  }
  return out;
};

type PageDef = { id: string; route: string; api?: Record<string, unknown | ((r: Route) => unknown)> };

// Loop-ready list — extend `api` per page as it is pixel-matched.
const PAGES: PageDef[] = [
  { id: 'trends', route: '/#/trends', api: { 'GET /api/dashboard/trends': trendsSeries() } },
];

test.use({
  viewport: { width: 1440, height: 900 },
  // The pre-installed Chromium (build 1243) differs from the browser build this
  // Playwright wants; point at the stable symlink rather than re-downloading.
  launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] },
});

for (const p of PAGES) {
  test(`screenshot: ${p.id}`, async ({ page }) => {
    await signIn(page, { mode: 'Single', role: 'Admin', api: p.api });
    await page.goto(p.route);
    // Let charts and any async section settle before capturing.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `${p.id}.png`), fullPage: true });
  });
}
