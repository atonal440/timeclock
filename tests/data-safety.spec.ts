import { test, expect, type Page } from '@playwright/test';

// Ways the log could be lost or distorted without the user noticing.

test.use({ serviceWorkers: 'block' });

// Seed from a blank page on the same origin (see preview.spec.ts). Strings
// are stored as they are, so a test can plant damaged JSON.
async function seed(page: Page, data: Record<string, unknown>) {
  await page.route('**/__seed', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/__seed');
  await page.evaluate(d => {
    localStorage.clear();
    for (const [k, v] of Object.entries(d)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, data);
}

const entries = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('tc-entries') || '[]'));
const tab = (page: Page, name: string) => page.locator('.nav-btn', { hasText: name }).click();
const at = (day: number, h: number, m: number, s = 0) => new Date(2024, 2, day, h, m, s).toISOString();
const session = (account: string, start: string, end: string) =>
  [{ type: 'i', datetime: start, account }, { type: 'o', datetime: end }];

const PROJECTS = { 'tc-projects': ['Acme', 'Garden'] };

test('two open tabs share one log', async ({ page, context }) => {
  await seed(page, PROJECTS);
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');

  await page.locator('.project-btn', { hasText: 'Acme' }).click();
  await expect(other.locator('.status-account')).toHaveText('Acme');
  await other.locator('.project-btn', { hasText: 'Garden' }).click();
  await expect(page.locator('.status-account')).toHaveText('Garden');
  expect((await entries(page)).map((e: { account?: string }) => e.account ?? '-')).toEqual(['Acme', '-', 'Garden']);
});

test('an edit is refused if another tab changed the log meanwhile', async ({ page, context }) => {
  await seed(page, { ...PROJECTS, 'tc-entries': session('Acme', at(5, 9, 0), at(5, 10, 0)) });
  await page.goto('/');
  await tab(page, 'Log');
  await page.getByRole('button', { name: 'Edit session' }).click();
  const other = await context.newPage();
  await other.goto('/');
  await other.locator('.project-btn', { hasText: 'Garden' }).click();
  await expect(page.locator('.status-account')).toHaveText('Garden');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.form-error')).toContainText('changed in another tab');
});

test('a failed save is reported', async ({ page }) => {
  await seed(page, PROJECTS);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'tc-entries') throw new DOMException('full', 'QuotaExceededError');
      setItem.call(this, k, v);
    };
  });
  await page.goto('/');
  await expect(page.locator('.storage-banner')).toHaveCount(0);
  await page.locator('.project-btn', { hasText: 'Acme' }).click();
  await expect(page.locator('.storage-banner')).toContainText("aren't saved");
});

test('a damaged log is reported and kept', async ({ page }) => {
  const damaged = '[{"type":"i","datetime":"2024-01-0';
  await seed(page, { ...PROJECTS, 'tc-entries': damaged });
  await page.goto('/');
  await expect(page.locator('.storage-banner')).toContainText('damaged');
  await page.locator('.project-btn', { hasText: 'Acme' }).click();
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('tc-entries'))).toContain('Acme');
  expect(await page.evaluate(() => localStorage.getItem('unreadable:tc-entries'))).toBe(damaged);
});

test('changing only the project keeps the exact times', async ({ page }) => {
  // A 40-second session, then one switched to mid-minute.
  const log = [
    ...session('Acme', at(5, 8, 0, 10), at(5, 8, 0, 50)),
    ...session('Acme', at(5, 9, 0, 20), at(5, 9, 30, 45)),
    ...session('Garden', at(5, 9, 30, 45), at(5, 11, 0, 10)),
  ];
  await seed(page, { ...PROJECTS, 'tc-entries': log });
  await page.goto('/');
  await tab(page, 'Log');
  for (const [n, project] of [[0, 'Garden'], [2, 'Acme']] as const) {
    await page.getByRole('button', { name: 'Edit session' }).nth(n).click();
    await page.locator('#edit-account').selectOption(project);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.modal')).toHaveCount(0);
  }
  const saved = await entries(page);
  expect(saved.map((e: { datetime: string }) => e.datetime)).toEqual(log.map(e => e.datetime));
  expect(saved.map((e: { account?: string }) => e.account).filter(Boolean)).toEqual(['Garden', 'Acme', 'Acme']);
});

test('clearing all data can be undone, and warns about the Gist backup', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.fulfill({
    contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}',
  }));
  await seed(page, {
    ...PROJECTS,
    'tc-entries': session('Acme', at(5, 9, 0), at(5, 10, 0)),
    'tc-sync': { token: 't', gistId: 'abc', gistUrl: 'https://gist.github.com/abc' },
  });
  await page.goto('/');
  await tab(page, 'Projects');
  await page.getByRole('button', { name: /Clear all data/ }).click();
  await expect(page.locator('.modal-body')).toContainText('Gist backup will be emptied');
  await page.locator('.modal-confirm').click();
  await expect.poll(() => entries(page)).toHaveLength(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => entries(page)).toHaveLength(2);
});

test('days past the first 60 can be reached', async ({ page }) => {
  const log = Array.from({ length: 70 }, (_, i) => session('Acme', at(1 + i, 9, 0), at(1 + i, 10, 0))).flat();
  await seed(page, { ...PROJECTS, 'tc-entries': log });
  await page.goto('/');
  await tab(page, 'Log');
  await expect(page.locator('.day-card')).toHaveCount(60);
  await page.getByRole('button', { name: 'Show older (10 more days)' }).click();
  await expect(page.locator('.day-card')).toHaveCount(70);
});

test('a removed project leaves the list and can be added back', async ({ page }) => {
  await seed(page, { ...PROJECTS, 'tc-entries': session('Acme', at(5, 9, 0), at(5, 10, 0)) });
  await page.goto('/');
  await tab(page, 'Projects');
  await page.getByRole('button', { name: 'Delete Acme' }).click();
  await page.locator('.modal-confirm').click();
  await expect(page.locator('.project-flat-row')).toHaveText([/Garden/]);
  await page.getByRole('button', { name: /1 only in past sessions/ }).click();
  await page.getByRole('button', { name: 'Add Acme back' }).click();
  await expect(page.getByRole('button', { name: 'Delete Acme' })).toBeVisible();
});
