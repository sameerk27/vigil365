import { test, type Route } from '@playwright/test';
import { signIn } from './fixtures';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Baseline capture for the pixel-match work (docs/PIXEL_MATCH_PLAN.md). Renders each
 * page on the fake-auth stub server at the design's 1440×900 frame and writes a PNG
 * per page to screenshots/. Pages without stub data render their normal empty/error
 * state, which still shows the shell and page chrome; populate `api` below as each
 * page is matched.
 *
 * This asserts nothing — it is a local visual-baseline tool, not a CI gate — so the
 * tests are declared skipped unless VIGIL_SHOTS=1 is set. That keeps the harness out
 * of the normal e2e run (CI included, where it would only add time) while staying one
 * command away locally:
 *
 *   VIGIL_SHOTS=1 npx playwright test e2e/signed-in/screenshots.spec.ts --project signed-in
 *
 * It uses Playwright's own browser by default. In a container whose pre-installed
 * Chromium differs from the build this Playwright expects, point VIGIL_SHOTS_CHROMIUM
 * at a working binary; CI and a normal checkout leave it unset.
 */

const ENABLED = process.env.VIGIL_SHOTS === '1';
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

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

// Representative Overview data so the board-matched top renders populated.
const overviewApi = () => {
  const sevs = ['Critical', 'Critical', 'High', 'High', 'High', 'Medium', 'Medium', 'Low'];
  const titles = ['Impossible-travel sign-in', 'Mass file download — OneDrive', 'Legacy auth from new IP',
    'Admin role assigned off-hours', 'Risky OAuth consent granted', 'Suspicious inbox rule',
    'Unfamiliar sign-in properties', 'Password spray detected'];
  const users = ['j.okafor', 'r.patel', 'svc-billing', 'm.santos', 'a.lindqvist', 'k.tanaka', 'p.dubois', 'l.rossi'];
  const items = sevs.map((severity, i) => ({
    id: i + 1, alertType: 'risk', service: i % 2 ? 'EntraId' : 'DefenderXdr', severity,
    title: titles[i], userPrincipalName: `${users[i]}@contoso.test`,
    detectedAt: hoursAgo(i === 0 ? 0.03 : i), lastUpdatedAt: hoursAgo(i),
    isResolved: false, assignedTo: i < 2 ? null : 'analyst@contoso.test',
  }));
  const trend = Array.from({ length: 24 }, (_, k) => ({
    date: new Date(Date.now() - (23 - k) * 3 * 86_400_000).toISOString().slice(0, 10),
    score: 560 + k * 2.2, maxScore: 850,
  }));
  return {
    'GET /api/dashboard/overview': { totalActive: 148, highPriority: 31, criticalCount: 7, generatedAt: hoursAgo(0.07),
      byService: [{ service: 'EntraId', count: 52 }, { service: 'DefenderXdr', count: 40 }, { service: 'Intune', count: 33 }, { service: 'ExchangeOnline', count: 23 }],
      trends: [], lastRun: { startedAt: hoursAgo(0.1), completedAt: hoursAgo(0.07), status: 'Succeeded', alertsUpserted: 2140, sourceFailures: 0 } },
    'GET /api/dashboard/securescore': { configured: true, currentScore: 612, maxScore: 850, percentage: 72, trend },
    'GET /api/dashboard/identity': { configured: true, mfa: { registered: 460, total: 500, percentage: 92 },
      guests: { total: 8, active: 5 }, riskyUsers: 2, signIns: { total: 0, failed: 0, risky: 0, foreign: 0 }, foreignSignIns: [], recentAdminActivity: [] },
    'GET /api/dashboard/devices': { nonCompliant: 12, notCheckedIn: 3, totalDevices: 300, compliancePct: 86, nonCompliantDevices: [] },
    'GET /api/dashboard/servicehealth': { total: 1, issues: [{ title: 'Teams — service degradation (TM12345)', severity: 'Medium', detectedAt: hoursAgo(5) }] },
    'GET /api/alerts': { items, total: 148 },
    'GET /api/dashboard/defender-alerts': { configured: true, total: 40, bySeverity: { critical: 3, high: 12, medium: 18, low: 7 }, bySource: {},
      alerts: items.slice(0, 5).map(a => ({ title: a.title, severity: a.severity.toLowerCase(), status: 'new', serviceSource: 'defenderXdr' })) },
  };
};

type PageDef = { id: string; route: string; api?: Record<string, unknown | ((r: Route) => unknown)> };

// Loop-ready list — extend `api` per page as it is pixel-matched.
const PAGES: PageDef[] = [
  { id: 'overview', route: '/#/overview', api: overviewApi() },
  { id: 'trends', route: '/#/trends', api: { 'GET /api/dashboard/trends': trendsSeries() } },
];

test.use({
  viewport: { width: 1440, height: 900 },
  // Default to Playwright's own browser (as every other spec does). Only override
  // when VIGIL_SHOTS_CHROMIUM names a binary — for a container whose pre-installed
  // Chromium differs from the build this Playwright expects.
  ...(process.env.VIGIL_SHOTS_CHROMIUM
    ? { launchOptions: { executablePath: process.env.VIGIL_SHOTS_CHROMIUM, args: ['--no-sandbox'] } }
    : {}),
});

for (const p of PAGES) {
  // test.skip(title, body) declares the test as skipped without starting the browser,
  // so an unset VIGIL_SHOTS launches nothing in CI.
  (ENABLED ? test : test.skip)(`screenshot: ${p.id}`, async ({ page }) => {
    await signIn(page, { mode: 'Single', role: 'Admin', api: p.api });
    await page.goto(p.route);
    // Let charts and any async section settle before capturing.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `${p.id}.png`), fullPage: true });
  });
}
