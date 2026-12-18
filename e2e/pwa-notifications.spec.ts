import { expect, test, type Page } from '@playwright/test';

async function signInAsDemo(page: Page, traderName: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In' }).first().click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(traderName, 'i') })
    .click();
  await expect(page.getByTestId('account-menu-button')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
}

test.describe('Mobile PWA Installations & Notifications', () => {
  test('serves PWA manifest, icons, offline page, and registers Service Worker', async ({
    page,
    request,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
      shortcuts: Array<{ name: string; url: string }>;
    };
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toContain('/');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4);
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status()).toBe(200);
      expect(iconRes.headers()['content-type']).toContain('image/png');
    }

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['cache-control']).toContain('no-cache');

    const offlineRes = await request.get('/offline.html');
    expect(offlineRes.status()).toBe(200);
    expect(await offlineRes.text()).toContain('You are offline');

    await page.goto('/');
    const swActive = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swActive).toBe(true);
    expect(pageErrors).toEqual([]);
  });

  test('delivers cross-user notifications to Notification Bell and navigates to trade', async ({
    browser,
  }) => {
    const aliceCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const diegoCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    try {
      const alicePage = await aliceCtx.newPage();
      const diegoPage = await diegoCtx.newPage();

      await signInAsDemo(alicePage, 'Alice');
      await signInAsDemo(diegoPage, 'Diego');

      await diegoPage.getByRole('button', { name: /Trades & Chat/i }).first().click();
      await expect(diegoPage.getByPlaceholder(/Write a message/i)).toBeVisible();

      const uniqueAlertText = `pwa-notif-ping-${Date.now()}`;
      await diegoPage.getByPlaceholder(/Write a message/i).fill(uniqueAlertText);
      await diegoPage.getByRole('button', { name: 'Send' }).click();
      await expect(diegoPage.getByText(uniqueAlertText)).toBeVisible();

      await alicePage.reload();
      await expect(alicePage.getByTestId('notifications-unread-badge')).toBeVisible();

      await alicePage.getByTestId('notifications-button').click();
      const popover = alicePage.getByTestId('notifications-popover');
      await expect(popover).toBeVisible();
      await expect(popover.getByText(uniqueAlertText)).toBeVisible();

      await popover.getByTestId('notification-item').filter({ hasText: uniqueAlertText }).first().click();
      await expect(popover).toBeHidden();
      await expect(alicePage.locator('#main-content').getByText(uniqueAlertText)).toBeVisible();
    } finally {
      await aliceCtx.close();
      await diegoCtx.close();
    }
  });

  test('renders mobile bottom navigation cleanly on 390x844 viewport with zero horizontal overflow', async ({
    browser,
  }) => {
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });

    try {
      const page = await mobileCtx.newPage();
      await signInAsDemo(page, 'Alice');

      const bottomNav = page.getByTestId('mobile-bottom-nav');
      await expect(bottomNav).toBeVisible();
      await expect(page.getByTestId('nav-menu-button')).toHaveCount(0);
      await expect(page.locator('nav')).toHaveCount(1);

      await page.getByTestId('mobile-nav-matches').click();
      await expect(page.getByRole('heading', { name: /Matches & 3-Way Swaps/i })).toBeVisible();

      await page.getByTestId('mobile-nav-trades').click();
      await expect(page.getByPlaceholder(/Write a message/i)).toBeVisible();

      await page.getByTestId('mobile-nav-discover').click();
      await expect(page.getByText(/Breville Espresso Machine/i).first()).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow).toBeLessThanOrEqual(1);
    } finally {
      await mobileCtx.close();
    }
  });

  test('saves notification preferences and creates a test alert from Profile', async ({
    page,
  }) => {
    await signInAsDemo(page, 'Alice');

    await page.getByTestId('account-menu-button').click();
    await page.getByRole('button', { name: /Profile & Locations/i }).click();

    const notifSection = page.getByTestId('profile-notifications-section');
    await expect(notifSection).toBeVisible();

    const matchAlertsCheckbox = notifSection.getByLabel(/High-fit match alerts/i);
    await matchAlertsCheckbox.uncheck();
    await page.getByTestId('profile-save-notifications-button').click();
    await expect(page.getByText(/Notification preferences saved/i)).toBeVisible();

    await page.getByTestId('profile-test-notification-button').click();
    await expect(page.getByText(/Test notification created/i)).toBeVisible();

    await page.getByRole('button', { name: /Close Trader Profile/i }).click();

    await page.getByTestId('notifications-button').click();
    const popover = page.getByTestId('notifications-popover');
    await expect(popover).toBeVisible();
    await expect(popover.getByText(/Test alert from BarterVerse/i).first()).toBeVisible();
  });
});
