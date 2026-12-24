import { test, expect } from '@playwright/test';

// Playwright only supports service workers going offline in Chromium.
test.skip(({ browserName }) => browserName !== 'chromium', 'needs Chromium');

test('opens offline after a single visit', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
    }
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.status-idle')).toBeVisible();
});
