import { test, expect } from '@playwright/test';
import { signIn } from './fixtures';

const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const alert = (id: number, over: object) => ({
  id, alertType: 'RiskyUser', service: 'EntraId', severity: 'High', title: `Alert ${id}`, userPrincipalName: `a.long.username.${id}@contoso.test`,
  detectedAt: at(id), lastUpdatedAt: at(id), isResolved: false, ...over,
});
const longTitle = 'Exchange issue: Users may not be able to open email file attachments or see the "Open" option in the new Outlook desktop app';
const open = [alert(9001, { severity: 'Critical', detectedAt: at(900) }), alert(9002, { title: longTitle, service: 'ExchangeOnline' })];
const resolved = Array.from({ length: 200 }, (_, i) => alert(i + 1, { isResolved: true, severity: 'Informational' }));

/** Answers /api/alerts the way the server does: resolved and open rows apart. */
async function start(page: import('@playwright/test').Page) {
  await signIn(page, { mode: 'Single', role: 'Analyst', api: {
    'GET /api/dashboard/overview': { totalActive: 2, highPriority: 2, criticalCount: 1, bySeverity: { Critical: 1, High: 1 }, byService: [], trends: [], generatedAt: at(0) },
    'GET /api/dashboard/devices': { nonCompliant: 0, notCheckedIn: 0, totalDevices: 0, compliancePct: null, nonCompliantDevices: [] },
  } });
  await page.route('**/api/alerts?*', route => {
    const items = new URL(route.request().url()).searchParams.get('resolved') === 'true' ? resolved : open;
    return route.fulfill({ json: { items, total: items === open ? 2 : 416, page: 1, pageSize: 200 } });
  });
}

test('an old open critical alert is counted and listed behind 200 newer resolved ones', async ({ page }) => {
  await start(page);
  await page.goto('/#/overview');
  await expect(page.locator('.ov-kpi', { hasText: 'Critical' }).locator('.ov-kpi-v')).toHaveText('1');
  await expect(page.locator('.ov-kpi', { hasText: 'Devices compliant' })).toContainText('no devices enrolled');
  await expect(page.locator('.nav-item', { hasText: 'Alerts' }).locator('.nav-badge')).toHaveText('2');
  await page.locator('.ov-kpi', { hasText: 'Critical' }).click();
  await expect(page.locator('.queue-tbl tbody tr')).toHaveCount(1);
  await expect(page.locator('.queue-tbl')).toContainText('Alert 9001');
  // Opening the queue does not clear the badge: nothing has been dealt with yet.
  await expect(page.locator('.nav-item', { hasText: 'Alerts' }).locator('.nav-badge')).toHaveText('2');
});

test('every queue column fits on a laptop screen', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await start(page);
  await page.goto('/#/incidents');
  await expect(page.locator('.queue-tbl tbody tr')).toHaveCount(2);
  const { needed, available } = await page.locator('.queue-tbl').evaluate(t => ({ needed: t.scrollWidth, available: t.parentElement!.clientWidth }));
  expect(needed).toBeLessThanOrEqual(available);
});

test('Overview fits a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await start(page);
  await page.goto('/#/overview');
  const cut = await page.locator('.ov-kpi, .svc-tile, .ov-split-2 > .card, .ov-split-3 > .card').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
  expect(cut).toEqual([]);
});

// The app redraws every second. Each redraw used to move focus to the popup's Close
// button, so a dropdown shut and typing stopped before either could be used.
test('an alert can be triaged and given a note, and the queue shows it', async ({ page }) => {
  await start(page);
  const saved: unknown[] = [];
  const notes: object[] = [];
  await page.route('**/api/alerts/9002/workbench', route => { saved.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); });
  await page.route('**/api/alert-notes/security/9002', route => {
    if (route.request().method() === 'POST') notes.push({ id: 1, author: 'e2e@vigil365.test', createdAt: at(0), ...route.request().postDataJSON() });
    return route.fulfill({ json: route.request().method() === 'POST' ? notes[0] : notes });
  });
  await page.goto('/#/incidents');
  await page.locator('.queue-tbl tbody tr', { hasText: 'Exchange issue' }).click();
  const popup = page.getByRole('dialog');

  const note = popup.getByPlaceholder(/Add a note/);
  await note.click();
  await page.keyboard.type('Checked with', { delay: 120 });
  await page.waitForTimeout(1500);
  await page.keyboard.type(' the user');
  await expect(note).toHaveValue('Checked with the user');
  await page.keyboard.press('Enter');
  await expect(popup.locator('.triage-note-text')).toHaveText('Checked with the user');

  const disposition = popup.locator('.triage-row', { hasText: 'Disposition' }).locator('select');
  await disposition.focus();
  await page.waitForTimeout(1500);
  await expect(disposition).toBeFocused();
  await disposition.selectOption('escalated');
  await expect(disposition).toHaveValue('escalated');
  await popup.getByRole('button', { name: 'Assign to me' }).click();
  await expect(popup.locator('.triage-value').first()).toHaveText('e2e@vigil365.test');
  expect(saved).toEqual([{ disposition: 'escalated' }, { assignedTo: 'e2e@vigil365.test' }]);

  // Closing and reopening shows what was saved without waiting for a refresh.
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await page.locator('.queue-tbl tbody tr', { hasText: 'Exchange issue' }).click();
  await expect(disposition).toHaveValue('escalated');
});

test('the activity tables fit a laptop screen when addresses are long', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const who = 'a.very.long.username@contososandbox.example.test';
  await signIn(page, { mode: 'Single', role: 'Admin', api: {
    'GET /api/audit-events': { total: 1, page: 1, pageSize: 50, items: [{ id: 1, activity: 'Update application – Certificates and secrets management', category: 'ApplicationManagement', source: 'directoryAudit', actorUpn: who, targetName: 'A very long application name that an administrator typed in full once', result: 'success', occurredAt: at(1) }] },
    'GET /api/admin/users': [],
    'GET /api/admin/audit-log': [{ id: 1, timestamp: at(1), actorEmail: who, action: 'alert.disposition', targetType: 'user', targetId: who, details: 'disposition set to reviewed after checking with the user', ipAddress: '203.0.113.10' }],
  } });
  for (const [route, text] of [['activityfeed', 'Certificates and secrets'], ['users', 'disposition set to reviewed']]) {
    await page.goto(`/#/${route}`);
    const table = page.locator('table', { hasText: text });
    await expect(table).toBeVisible();
    const { needed, available } = await table.evaluate(t => ({ needed: t.scrollWidth, available: t.parentElement!.clientWidth }));
    expect(needed, route).toBeLessThanOrEqual(available);
  }
});
