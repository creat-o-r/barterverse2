import { expect, test, type Page } from '@playwright/test';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

async function signInAsDemo(page: Page, traderName: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In' }).first().click();
  await page.getByRole('button', { name: new RegExp(traderName, 'i') }).click();
  await expect(page.getByRole('button', { name: /List Item/i }).first()).toBeVisible();
}

test.describe('BarterVerse v2 E2E Smoke Suite', () => {
  test('serves health, Discover feed, and OpenGraph tags on /items/:id', async ({
    page,
    request,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as { ok?: boolean };
    expect(healthJson.ok).toBe(true);

    await page.goto('/');
    await expect(page.getByText(/Breville Espresso Machine/i).first()).toBeVisible();

    const itemsRes = await request.get('/api/items');
    expect(itemsRes.status()).toBe(200);
    const itemsJson = (await itemsRes.json()) as { items: Array<{ id: string }> };
    expect(itemsJson.items.length).toBeGreaterThan(0);

    const firstId = encodeURIComponent(itemsJson.items[0].id);
    const ogRes = await request.get(`/items/${firstId}`, {
      headers: { Accept: 'text/html' },
    });
    expect(ogRes.status()).toBe(200);
    const ogHtml = await ogRes.text();
    expect(ogHtml).toContain('property="og:title"');
    expect(pageErrors).toEqual([]);
  });

  test('signs in as Alice, creates a listing, and navigates to Matches & Cycles', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    const uniqueTitle = `Playwright Test Tripod ${Date.now()}`;
    await page.getByRole('button', { name: /List Item/i }).first().click();
    await page.locator('#item-name').fill(uniqueTitle);
    await page.locator('#item-desc').fill('Sturdy carbon fiber tripod. No scratches.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(uniqueTitle).first()).toBeVisible();

    await page.getByRole('button', { name: /Matches & Cycles/i }).first().click();
    await expect(
      page.getByRole('heading', { name: /Match Explorer & 3-Way Cycles/i })
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('delivers live 2-user WebSocket trade chat and handles PNG upload', async ({ browser }) => {
    const aliceCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const diegoCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    try {
      const alicePage = await aliceCtx.newPage();
      const diegoPage = await diegoCtx.newPage();

      await signInAsDemo(alicePage, 'Alice');
      await signInAsDemo(diegoPage, 'Diego');

      await alicePage.getByRole('button', { name: /Trades & Chat/i }).first().click();
      await diegoPage.getByRole('button', { name: /Trades & Chat/i }).first().click();

      await expect(alicePage.getByText('WS Live')).toBeVisible();
      await expect(diegoPage.getByText('WS Live')).toBeVisible();

      const liveText = `e2e-ws-${Date.now()}`;
      await alicePage.getByPlaceholder(/Write a message/i).fill(liveText);
      await alicePage.getByRole('button', { name: 'Send' }).click();

      await expect(alicePage.getByText(liveText)).toBeVisible();
      await expect(diegoPage.getByText(liveText)).toBeVisible();

      const uploadRes = await aliceCtx.request.post('/api/uploads', {
        multipart: {
          file: {
            name: 'tiny.png',
            mimeType: 'image/png',
            buffer: TINY_PNG,
          },
        },
      });
      expect(uploadRes.status()).toBe(201);
      const uploaded = (await uploadRes.json()) as { url: string; key: string };
      expect(uploaded.url).toBeTruthy();

      const fetchImgRes = await aliceCtx.request.get(uploaded.url);
      expect(fetchImgRes.status()).toBe(200);
      expect(fetchImgRes.headers()['content-type']).toContain('image/png');
    } finally {
      await aliceCtx.close();
      await diegoCtx.close();
    }
  });
});
