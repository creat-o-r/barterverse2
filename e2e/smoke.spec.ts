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

  test('shows live AI status and recorded activity in the AI badge popover', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');

    const badge = page.getByTestId('ai-status-badge');
    const popover = page.getByTestId('ai-status-popover');

    await expect(badge).toBeVisible();
    await badge.click();
    await expect(popover).toBeVisible();
    await expect(popover.getByText(/Platform AI/i)).toBeVisible();

    await popover.getByRole('button', { name: /Connect AI|Configure/i }).click();
    const byoDialog = page.getByRole('dialog');
    await expect(byoDialog.getByText(/Zero-Vault Client BYO-AI/i)).toBeVisible();
    await byoDialog.getByRole('button', { name: 'Cancel' }).click();

    await signInAsDemo(page, 'Alice');

    await page.getByRole('button', { name: /Quick-List/i }).first().click();
    await page.getByRole('button', { name: /Fill Example/i }).click();
    await page.getByRole('button', { name: /Extract Cards/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \([1-9]/i)).toBeVisible();

    await badge.click();
    await expect(popover).toBeVisible();
    await expect(popover.getByText('Quick-List Extract')).toBeVisible();
    await expect(popover.getByText(/\b\d+\s*ms|\d+\.\ds\b/)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('makes value tiers obvious in Discover, Tier Guide popover, and List Item selector', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');

    // Discover immediately renders the always-visible Swap Tiers bar & kind-aware cards with zero $ currency
    const tierStrip = page.getByTestId('value-tier-strip');
    await expect(tierStrip).toBeVisible();
    await expect(tierStrip.getByText('Tier 1 · Small')).toBeVisible();
    await expect(tierStrip.getByText('Tier 5 · Flagship')).toBeVisible();
    await expect(page.getByText(/Tier 3 · Substantial \(Solid gear\)/i).first()).toBeVisible();
    await expect(page.getByText(/Tier 3 · Substantial \(Half-day skill\)/i).first()).toBeVisible();
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\$\d+|\${2,}/);

    // Clicking a Swap Tier pill filters Discover items via /api/items?valueTier=4
    await tierStrip.getByRole('button', { name: /Tier 4 · Major/i }).click();
    await expect(page.getByText(/Tier 4 · Major \(High-end gear\)/i).first()).toBeVisible();
    await tierStrip.getByRole('button', { name: 'All Tiers' }).click();

    // Swap Tier popover explains all 5 barter levels with zero $ currency
    await page.getByTestId('value-tier-guide-btn').click();
    const guidePopover = page.getByTestId('value-tier-guide-popover');
    await expect(guidePopover).toBeVisible();
    await expect(guidePopover.getByText(/Swap Tier Guide \(1–5\)/i)).toBeVisible();
    await expect(guidePopover.getByText('Pocket item or quick favor')).toBeVisible();
    await expect(guidePopover.getByText('Centerpiece gear or multi-day project')).toBeVisible();
    expect(await guidePopover.innerText()).not.toContain('$');
    await guidePopover.getByRole('button', { name: 'Close swap tier guide' }).click();

    // List Item modal displays 5 visual radio Swap Tier cards tailored to Item Kind
    await signInAsDemo(page, 'Alice');
    await page.getByRole('button', { name: /List Item/i }).first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Tier 1', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Solid gear', { exact: true })).toBeVisible();
    await expect(dialog.getByText('High-end gear', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Centerpiece gear', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Half-day skill', { exact: true })).toHaveCount(0);

    // Switching Item Kind to service switches anchors to time/skill effort
    await dialog.locator('#item-kind').selectOption('service');
    await expect(dialog.getByText('Half-day skill', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Full-day skill', { exact: true })).toBeVisible();

    // Switching back to physical restores gear anchors
    await dialog.locator('#item-kind').selectOption('physical');
    await expect(dialog.getByText('High-end gear', { exact: true })).toBeVisible();

    await dialog.locator('label', { hasText: 'Major' }).click();
    await expect(dialog.getByText(/Tier 4 · Major \(High-end gear\):/i)).toBeVisible();

    const uniqueTitle = `Major Tier Camera ${Date.now()}`;
    await dialog.locator('#item-name').fill(uniqueTitle);
    await dialog.locator('#item-desc').fill('Clean mirrorless body, ready to swap.');
    await dialog.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(uniqueTitle).first()).toBeVisible();
    await expect(page.getByText(/Tier 4 · Major \(High-end gear\)/i).first()).toBeVisible();

    // Quick-List also shows Swap Tiers strip immediately before extracting cards
    await page.getByRole('button', { name: /Quick-List/i }).first().click();
    await expect(page.getByTestId('value-tier-strip')).toBeVisible();
    await expect(page.getByTestId('value-tier-strip').getByText('Tier 1 · Small')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('provides subtle optional collaborative design, test lab, and decentralized node manifest', async ({
    page,
    request,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const manifestRes = await request.get('/.well-known/barterverse-node.json');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { protocolVersion?: string };
    expect(manifest.protocolVersion).toBe('barterverse/0.1');

    await signInAsDemo(page, 'Alice');

    await page.getByRole('button', { name: 'Co-Design' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Open Lab & Network' })).toBeVisible();

    const uniqueProposal = `Minimalist E2E RFC ${Date.now()}`;
    await dialog.getByRole('button', { name: 'Propose Idea / RFC' }).click();
    await dialog.getByPlaceholder('Short, specific proposal title').fill(uniqueProposal);
    await dialog
      .getByPlaceholder(/What problem does it solve/i)
      .fill('Keep collaborative controls tucked cleanly in the footer modal.');
    await dialog.getByRole('button', { name: 'Share Proposal' }).click();
    await expect(dialog.getByText(uniqueProposal)).toBeVisible();

    await dialog.getByRole('tab', { name: 'Test Lab' }).click();
    await expect(dialog.getByText('Golden Benchmark Suite')).toBeVisible();
    await dialog.getByRole('switch').click();
    await expect(dialog.getByRole('switch')).toHaveAttribute('aria-checked', 'true');

    await dialog.getByRole('tab', { name: 'Network' }).click();
    await expect(dialog.getByText('Data Portability')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Export My Data (JSON)' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Close Open Lab & Network' }).click();
    await expect(page.getByRole('button', { name: 'QA on' })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
