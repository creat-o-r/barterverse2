import { expect, test, type Page } from '@playwright/test';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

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

async function openSingleItemForm(page: Page): Promise<void> {
  await page.getByTestId('list-single-button').click();
  await expect(page.getByRole('heading', { name: 'List Something' })).toBeVisible();
  await expect(page.locator('#item-name')).toBeVisible();
}

async function openQuickList(page: Page): Promise<void> {
  await page.getByTestId('nav-quick-list-submit').click();
  await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeVisible();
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
    await openSingleItemForm(page);
    await page.locator('#item-name').fill(uniqueTitle);
    await page.locator('#item-desc').fill('Sturdy carbon fiber tripod. No scratches.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(uniqueTitle).first()).toBeVisible();

    await page.getByRole('button', { name: /Matches & Cycles/i }).first().click();
    await expect(
      page.getByRole('heading', { name: /Matches & 3-Way Swaps/i })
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

    await openQuickList(page);
    await page.getByRole('button', { name: /Fill Example/i }).click();
    await page.getByRole('button', { name: /Extract Cards/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \([1-9]/i)).toBeVisible();

    await badge.click();
    await expect(popover).toBeVisible();
    await expect(popover.getByText('Quick-List Extract')).toBeVisible();
    await expect(popover.getByText(/\b\d+\s*ms|\d+\.\ds\b/)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('keeps value tiers hidden from the UI and enforces zero currency symbols', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');
    await expect(page.getByText(/Breville Barista Express/i).first()).toBeVisible();

    // No tier bars, badges, or currency symbols appear in Discover
    await expect(page.getByTestId('value-tier-strip')).toHaveCount(0);
    await expect(page.getByTestId('value-tier-guide-btn')).toHaveCount(0);
    await expect(page.getByTestId('value-tier-badge')).toHaveCount(0);
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\$\d+|\${2,}/);

    // Single Item tab has no tier picker; user just fills item details and publishes
    await signInAsDemo(page, 'Alice');
    await openSingleItemForm(page);

    await expect(page.getByText(/Swap Tier/i)).toHaveCount(0);
    await expect(page.getByText(/Estimated Value Tier/i)).toHaveCount(0);

    const uniqueTitle = `Mirrorless Camera ${Date.now()}`;
    await page.locator('#item-name').fill(uniqueTitle);
    await page.locator('#item-desc').fill('Clean mirrorless body, ready to swap.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(uniqueTitle).first()).toBeVisible();
    await expect(page.getByTestId('value-tier-badge')).toHaveCount(0);

    // Quick-List also keeps tier UI hidden
    await openQuickList(page);
    await expect(page.getByTestId('value-tier-strip')).toHaveCount(0);
    await expect(page.getByTestId('value-tier-guide-btn')).toHaveCount(0);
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

    // All collaborative UI (Co-Design, Roles, Test Lab, Network, QA on) stays hidden in Regular mode
    await expect(page.getByTestId('footer-collab-design')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-growth')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-test')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-network')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Co-Design' })).toHaveCount(0);

    // Switch to Experiments mode to reveal Open Lab & Network footer tools
    await page.getByTestId('ui-mode-experiments').click();
    await expect(page.getByTestId('footer-collab-design')).toBeVisible();

    await page.getByRole('button', { name: 'Co-Design' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Open Lab & Network' })).toBeVisible();
    await expect(dialog.getByTestId('open-lab-cicd-strip')).toBeVisible();
    await expect(dialog.getByTestId('open-lab-staging-link')).toBeVisible();
    await expect(dialog.getByTestId('open-lab-staging-link')).toHaveAttribute(
      'href',
      'https://barterverse2-staging.tlayenplatform.workers.dev'
    );
    await expect(dialog.getByRole('link', { name: /CI Workflow/i })).toBeVisible();

    const uniqueProposal = `Minimalist E2E RFC ${Date.now()}`;
    await dialog.getByRole('button', { name: 'Propose Idea / RFC' }).click();
    await dialog.getByPlaceholder('Short, specific proposal title').fill(uniqueProposal);
    await dialog
      .getByPlaceholder(/What problem does it solve/i)
      .fill('Keep collaborative controls tucked cleanly in the footer modal.');
    await dialog.getByRole('button', { name: 'Share Proposal' }).click();
    await expect(dialog.getByText(uniqueProposal)).toBeVisible();

    // Community Roles tab: verify summary strip, seeded claims, claiming/completing/releasing a role, and outreach ideas
    await dialog.getByRole('tab', { name: 'Community Roles' }).click();
    await expect(dialog.getByTestId('growth-pulse-strip')).toBeVisible();
    await expect(dialog.getByTestId('growth-role-card-pool_captain')).toContainText(
      'Bay Area Camera & Studio Pool'
    );

    const giftCard = dialog.getByTestId('growth-role-card-gift_catalyst');
    await expect(giftCard).toBeVisible();
    await giftCard.getByRole('button', { name: 'Claim Role' }).click();
    const roleFocus = `Mission Gift-It-Forward ${Date.now()}`;
    await giftCard.getByLabel(/Group, topic, or neighborhood/i).fill(roleFocus);
    await giftCard.getByRole('button', { name: 'Confirm Claim' }).click();
    await expect(giftCard.getByText(roleFocus)).toBeVisible();

    await giftCard.getByRole('button', { name: 'Mark Done' }).click();
    await expect(giftCard.getByText('completed', { exact: true })).toBeVisible();
    await giftCard.getByRole('button', { name: 'Leave Role' }).click();
    await expect(giftCard.getByText(roleFocus)).toHaveCount(0);

    const campaignTitle = `Indie Skill Swap Weekend ${Date.now()}`;
    await dialog.getByRole('button', { name: 'Suggest Outreach Idea' }).click();
    await dialog.getByLabel(/Title \*/i).fill(campaignTitle);
    await dialog
      .getByLabel(/Details & group/i)
      .fill('Invite 15 indie builders into a shared skill-swap pool over the weekend.');
    await dialog.getByRole('button', { name: 'Share Idea' }).click();
    await expect(
      dialog.getByRole('tabpanel', { name: 'Community Roles' }).getByText(campaignTitle)
    ).toBeVisible();

    const dialogText = await dialog.innerText();
    expect(dialogText).not.toMatch(/\$\d+|\${2,}/);

    await dialog.getByRole('tab', { name: 'Test Lab' }).click();
    await expect(dialog.getByText('Golden Benchmark Suite')).toBeVisible();
    await dialog.getByRole('button', { name: 'Run Check' }).click();
    await expect(dialog.getByTestId('open-lab-gate-status')).toContainText('PASS');
    await dialog.getByRole('switch').click();
    await expect(dialog.getByRole('switch')).toHaveAttribute('aria-checked', 'true');

    await dialog.getByRole('tab', { name: 'Network' }).click();
    await expect(dialog.getByText('open-lab-cicd')).toBeVisible();
    await expect(dialog.getByText('Data Portability')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Export My Data (JSON)' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Close Open Lab & Network' }).click();
    await expect(page.getByRole('button', { name: 'QA on' })).toBeVisible();

    // Footer Roles button opens directly onto the Community Roles tab
    await page.getByRole('button', { name: 'Roles', exact: true }).click();
    await expect(dialog.getByRole('tab', { name: 'Community Roles' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(dialog.getByTestId('growth-pulse-strip')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close Open Lab & Network' }).click();

    // Switching back to Regular mode hides all collab footer tools and QA pill again
    await page.getByTestId('ui-mode-regular').click();
    await expect(page.getByTestId('footer-collab-design')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-growth')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-test')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-network')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'QA on' })).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('renders simplified responsive navigation, + List menu, clearer Matches & Trades, and mobile popover', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    // Desktop 1280x720
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    await expect(page.locator('nav')).toHaveCount(1);
    const header = page.locator('header.bv-header');
    await expect(header).toHaveClass(/is-wide/);
    await expect(header.locator('.bv-header-brand')).toHaveCount(0);
    await expect(header.getByText(/BarterVerse|Zero-Vault Multi-Party Barter/i)).toHaveCount(0);
    await expect(page.getByTestId('nav-menu-button')).toBeHidden();

    // Top nav contains only Discover, Matches, Trades (no Projects or Quick-List)
    const primaryNavList = page.getByTestId('primary-nav-list');
    await expect(primaryNavList.locator('.bv-nav-item')).toHaveCount(3);
    await expect(primaryNavList.getByRole('button', { name: /Projects/i })).toHaveCount(0);
    await expect(primaryNavList.getByRole('button', { name: /Quick-List/i })).toHaveCount(0);

    const desktopMetrics = await page.evaluate(() => {
      const inner = document.querySelector('.bv-header-inner');
      const items = Array.from(document.querySelectorAll('.bv-nav-list .bv-nav-item'));
      return {
        scrollWidth: inner ? inner.scrollWidth : 0,
        clientWidth: inner ? inner.clientWidth : 0,
        maxBtnHeight: Math.max(0, ...items.map((el) => el.getBoundingClientRect().height)),
      };
    });
    expect(desktopMetrics.scrollWidth).toBeLessThanOrEqual(desktopMetrics.clientWidth + 1);
    expect(desktopMetrics.maxBtnHeight).toBeLessThanOrEqual(42);

    const discoverBtn = page.getByRole('button', { name: 'Discover' });
    const matchesBtn = page.getByRole('button', { name: /Matches & Cycles/i });
    await expect(discoverBtn).toHaveAttribute('aria-current', 'page');
    await matchesBtn.click();
    await expect(matchesBtn).toHaveAttribute('aria-current', 'page');
    await expect(discoverBtn).not.toHaveAttribute('aria-current', 'page');

    // AI status trigger is quiet & compact when idle, and opens popover on click
    const aiBadgeBox = await page.getByTestId('ai-status-badge').boundingBox();
    expect(aiBadgeBox?.width ?? 999).toBeLessThanOrEqual(44);

    // Sign in and verify inline split list pill, Matches Advanced drawer, and Account Menu popover
    await signInAsDemo(page, 'Alice');
    await expect(header).toHaveClass(/is-wide/);
    await expect(page.getByTestId('list-menu-popover')).toHaveCount(0);
    await expect(page.getByTestId('nav-list-pill')).toBeVisible();
    await expect(page.getByTestId('list-single-button')).toBeVisible();
    await expect(page.getByTestId('nav-quick-list-input')).toBeVisible();
    await expect(page.getByTestId('nav-photo-list-button')).toBeVisible();
    await expect(page.getByTestId('nav-quick-list-submit')).toBeVisible();

    const accountBtnBox = await page.getByTestId('account-menu-button').boundingBox();
    expect(accountBtnBox?.width ?? 999).toBeLessThanOrEqual(40);
    expect(accountBtnBox?.height ?? 999).toBeLessThanOrEqual(40);

    const signedInDesktopMetrics = await page.evaluate(() => {
      const inner = document.querySelector('.bv-header-inner');
      return {
        scrollWidth: inner ? inner.scrollWidth : 0,
        clientWidth: inner ? inner.clientWidth : 0,
      };
    });
    expect(signedInDesktopMetrics.scrollWidth).toBeLessThanOrEqual(
      signedInDesktopMetrics.clientWidth + 1
    );

    await matchesBtn.click();
    await expect(page.getByRole('heading', { name: /Matches & 3-Way Swaps/i })).toBeVisible();
    const advBtn = page.getByRole('button', { name: 'Advanced' });
    await expect(advBtn).toHaveAttribute('aria-expanded', 'false');
    await advBtn.click();
    await expect(advBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Matcher Strategy')).toBeVisible();

    // + button opens Single Item form in 1 click
    await page.getByTestId('list-single-button').click();
    await expect(page.getByRole('heading', { name: 'List Something' })).toBeVisible();
    await expect(page.locator('#item-name')).toBeVisible();

    // Typing into the inline nav bar and pressing Enter starts Quick-List (AI) and extracts cards
    const navQuickInput = page.getByTestId('nav-quick-list-input');
    await navQuickInput.fill('Offering a Keychron Q1 keyboard and wanting studio monitors');
    await navQuickInput.press('Enter');
    await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeVisible();
    await expect(navQuickInput).toHaveValue('');
    await expect(page.getByText(/Extracted Listing Cards \([1-9]/i)).toBeVisible();

    const accountBtn = page.getByTestId('account-menu-button');
    const accountPopover = page.getByTestId('account-menu-popover');
    await accountBtn.click();
    await expect(accountPopover).toBeVisible();

    await accountPopover.getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await accountPopover.getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await accountPopover.getByRole('button', { name: /My Projects/i }).click();
    await expect(
      page.getByRole('heading', { name: /Projects & Community Pools/i })
    ).toBeVisible();

    await accountBtn.click();
    await expect(accountPopover).toBeVisible();
    await accountPopover.getByRole('button', { name: /Profile & Locations/i }).click();
    const profileDialog = page.getByRole('dialog');
    await expect(profileDialog).toBeVisible();
    await profileDialog.getByRole('button', { name: /Close/i }).first().click();

    // Narrow tablet 640x812 while signed in (collapsed header popover without bottom nav)
    await page.setViewportSize({ width: 640, height: 812 });
    await expect(header).not.toHaveClass(/is-wide/);
    await expect(page.locator('nav')).toHaveCount(1);

    const navMenuBtn = page.getByTestId('nav-menu-button');
    const navList = page.getByTestId('primary-nav-list');
    await expect(navMenuBtn).toBeVisible();
    await navMenuBtn.click();
    await expect(navList).toBeVisible();

    await navList.getByRole('button', { name: /Matches & Cycles/i }).click();
    await expect(
      page.getByRole('heading', { name: /Matches & 3-Way Swaps/i })
    ).toBeVisible();
    await expect(navList).toBeHidden();
    await expect(navList.locator('button', { hasText: 'Matches' })).toHaveAttribute(
      'aria-current',
      'page'
    );

    await accountBtn.click();
    await expect(accountPopover).toBeVisible();
    await accountPopover.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible();

    // Mobile 375x812 (single bottom nav, no redundant hamburger)
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId('nav-menu-button')).toHaveCount(0);
    await expect(page.locator('nav')).toHaveCount(1);
    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();

    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(mobileOverflow).toBeLessThanOrEqual(375);

    await page.getByTestId('mobile-nav-discover').click();
    await expect(page.getByTestId('mobile-nav-discover')).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('mobile-nav-matches').click();
    await expect(page.getByTestId('mobile-nav-matches')).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByRole('heading', { name: /Sign in to see your matches/i })
    ).toBeVisible();

    // Also verify zero horizontal overflow on 375px when signed in + inline top-bar compose pill
    await page.getByRole('button', { name: 'Sign In' }).first().click();
    await page.getByRole('button', { name: /Alice/i }).click();
    await expect(page.getByTestId('account-menu-button')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Matches & 3-Way Swaps/i })
    ).toBeVisible();
    await expect(page.getByTestId('list-single-button')).toBeVisible();
    await expect(page.getByTestId('nav-quick-list-input')).toBeVisible();
    await expect(page.getByTestId('ai-status-badge')).toBeHidden();

    // Open Profile & Settings on mobile and verify inline Zero-Vault BYO-AI panel fits cleanly
    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('account-profile-button').click();
    const mobileProfileDialog = page.getByRole('dialog');
    await expect(mobileProfileDialog).toBeVisible();
    await mobileProfileDialog.getByTestId('profile-configure-ai-button').click();
    const mobileByoPanel = mobileProfileDialog.getByTestId('profile-byo-ai-panel');
    await expect(mobileByoPanel).toBeVisible();
    await expect(mobileByoPanel.getByText(/Zero-Vault Client BYO-AI/i)).toBeVisible();
    const mobileDialogOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(mobileDialogOverflow).toBeLessThanOrEqual(375);
    await mobileProfileDialog.getByRole('button', { name: /Close Trader Profile/i }).click();
    await expect(mobileProfileDialog).toBeHidden();

    const signedInMobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(signedInMobileOverflow).toBeLessThanOrEqual(375);

    expect(pageErrors).toEqual([]);
  });

  test('uploads, persists, and manages multiple listing images across Single Item, Quick-List, and Item Details', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // 1. Upload cover photo in Single Item form & publish
    await openSingleItemForm(page);
    await page.getByTestId('create-item-image-input').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    const createPicker = page.getByTestId('create-item-image-picker');
    await expect(createPicker.locator('img[src^="/api/uploads/"]')).toHaveCount(1);
    await expect(createPicker.getByText('Cover')).toBeVisible();

    const singleTitle = `Photo Camera ${Date.now()}`;
    await page.locator('#item-name').fill(singleTitle);
    await page.locator('#item-desc').fill('Mint camera with original strap.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    const singleCard = page.locator('article', { hasText: singleTitle }).first();
    await expect(singleCard).toBeVisible();
    await expect(singleCard.locator('img[src^="/api/uploads/"]')).toHaveCount(1);

    // 2. Open Details, add a second photo, verify gallery & Discover multi-photo badge
    await singleCard.getByRole('button', { name: 'Details' }).click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog.getByTestId('item-detail-gallery')).toBeVisible();

    await detailDialog.getByTestId('item-detail-image-input').setInputFiles({
      name: 'angle2.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(detailDialog.getByTestId('item-detail-photo-counter')).toHaveText('1 / 2');
    await expect(
      detailDialog.getByTestId('item-detail-image-picker').locator('img[src^="/api/uploads/"]')
    ).toHaveCount(2);

    await detailDialog.getByRole('button', { name: /Close/i }).first().click();
    await expect(singleCard.getByText('2 photos')).toBeVisible();

    // 3. Upload photo onto Quick-List extracted card and publish
    const navQuickInput = page.getByTestId('nav-quick-list-input');
    await navQuickInput.fill('Offering a Fuji X-T5 body for studio monitors');
    await navQuickInput.press('Enter');
    await expect(page.getByText(/Extracted Listing Cards \([1-9]/i)).toBeVisible();

    await page.getByTestId('quick-list-card-0-image-input').setInputFiles({
      name: 'fuji.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(
      page.getByTestId('quick-list-card-0-image-picker').locator('img[src^="/api/uploads/"]')
    ).toHaveCount(1);

    await page.getByRole('button', { name: /Publish \d+ Item/i }).click();
    const fujiCard = page.locator('article', { hasText: /Fuji X-T5/i }).first();
    await expect(fujiCard).toBeVisible();
    await expect(fujiCard.locator('img[src^="/api/uploads/"]')).toHaveCount(1);

    expect(pageErrors).toEqual([]);
  });

  test('refines extracted Quick-List drafts and existing live listings via chat', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    await openQuickList(page);
    await page.getByRole('button', { name: /Fill Example/i }).click();
    await page.getByRole('button', { name: /Extract Cards/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \(2\)/i)).toBeVisible();

    const chatInput = page.locator('#quick-list-chat-input');
    await chatInput.fill('Rename card #1 to Keychron Q1 Pro, add shipping, and remove card #2');
    await chatInput.press('Enter');

    await expect(page.getByText(/Extracted Listing Cards \(1\)/i)).toBeVisible();
    await expect(page.getByLabel('Card #1 name')).toHaveValue('Keychron Q1 Pro');
    await expect(page.getByRole('button', { name: 'ship', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByRole('button', { name: /Undo/i })).toBeVisible();

    await page.getByRole('button', { name: /Publish 1 Item/i }).click();
    const publishedHeading = page
      .locator('main')
      .getByRole('heading', { name: 'Keychron Q1 Pro' })
      .first();
    await expect(publishedHeading).toBeVisible();

    await publishedHeading.click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog.getByRole('button', { name: /Refine in Quick-List/i })).toBeVisible();
    await detailDialog.getByRole('button', { name: /Refine in Quick-List/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \(1\)/i)).toBeVisible();
    await expect(page.getByText('Live Listing', { exact: true })).toBeVisible();

    const uniqueTitle = `Alice Refined Keychron ${Date.now()}`;
    await page
      .locator('#quick-list-chat-input')
      .fill(`Rename card #1 to ${uniqueTitle} and set condition to brand new`);
    await page.getByRole('button', { name: /Refine Cards/i }).click();

    await expect(page.getByLabel('Card #1 name')).toHaveValue(uniqueTitle);
    await expect(page.locator('#draft-condition-0')).toHaveValue('new');

    await page.getByRole('button', { name: /Save Updates to 1 Listing/i }).click();
    await expect(
      page.locator('main').getByRole('heading', { name: uniqueTitle }).first()
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('switches between Regular and Experiments UI via footer toggle with Search-to-AI, My Listings hub, and inline edit', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');

    const regularBtn = page.getByTestId('ui-mode-regular');
    const experimentsBtn = page.getByTestId('ui-mode-experiments');
    await expect(regularBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(experimentsBtn).toHaveAttribute('aria-pressed', 'false');

    await experimentsBtn.click();
    await expect(experimentsBtn).toHaveAttribute('aria-pressed', 'true');

    // Persists across reload
    await page.reload();
    await expect(experimentsBtn).toHaveAttribute('aria-pressed', 'true');

    await signInAsDemo(page, 'Alice');

    // Ensure at least one photo listing and one newer text-only listing exist, then check Browse photo priority
    const upRes = await page.request.post('/api/uploads', {
      multipart: {
        file: { name: 'exp.png', mimeType: 'image/png', buffer: TINY_PNG },
      },
    });
    expect(upRes.status()).toBe(201);
    const uploaded = (await upRes.json()) as { url: string };
    const photoItemRes = await page.request.post('/api/items', {
      data: {
        intent: 'offer_trade',
        itemKind: 'physical',
        category: 'Electronics',
        name: `Featured Photo Gear ${Date.now()}`,
        description: 'Photographed gear that should appear first in Browse.',
        imageUrls: [uploaded.url],
      },
    });
    expect(photoItemRes.status()).toBe(201);

    const textWantRes = await page.request.post('/api/items', {
      data: {
        intent: 'want',
        itemKind: 'physical',
        category: 'Electronics',
        name: `Newer Text Want ${Date.now()}`,
        description: 'Newer text-only want that should appear after photo listings.',
        imageUrls: [],
      },
    });
    expect(textWantRes.status()).toBe(201);

    await page.reload();
    await expect(page.locator('main article').first()).toBeVisible();
    await expect(
      page.locator('main article').first().locator('img[src^="/api/uploads/"]')
    ).toHaveCount(1);

    const withPhotosBtn = page.getByTestId('filter-with-photos');
    await withPhotosBtn.click();
    await expect(withPhotosBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('main article').first()).toBeVisible();
    await expect(
      page.locator('main article:not(:has(img[src^="/api/uploads/"]))')
    ).toHaveCount(0);
    await withPhotosBtn.click();
    await expect(withPhotosBtn).toHaveAttribute('aria-pressed', 'false');

    // Empty search -> Post as Want with AI
    const query = `Eurorack Synth Case ${Date.now()}`;
    const searchInput = page.getByPlaceholder(/Search cameras, audio gear/i);
    await searchInput.fill(query);
    await expect(searchInput).toHaveValue(query);
    await page.getByRole('button', { name: 'Search', exact: true }).click();

    await expect(page.getByTestId('search-ai-empty-cta')).toBeVisible();
    await page.getByTestId('search-ai-post-want').click();

    await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeVisible();
    await expect(page.getByText(/Extracted Listing Cards \([1-9]/i)).toBeVisible();
    await expect(page.getByLabel('Card #1 intent')).toHaveValue('want');

    await page.getByRole('button', { name: /Publish \d+ Item/i }).click();
    await expect(page.getByTestId('discover-my-listings-tab')).toBeVisible();

    // Dedicated My Listings hub + inline Edit Details
    await page.getByTestId('discover-my-listings-tab').click();
    await expect(page.getByTestId('my-listings-summary')).toBeVisible();
    await expect(page.getByTestId('my-listings-summary').getByText(/My Offers \(/i)).toBeVisible();
    await expect(page.getByTestId('my-listings-summary').getByText(/My Wants \(/i)).toBeVisible();

    await page.locator('article').first().getByRole('button', { name: 'Edit' }).click();
    const detailDialog = page.getByRole('dialog');
    await detailDialog.getByTestId('item-detail-edit-button').click();

    const updatedTitle = `Experiments Edited Listing ${Date.now()}`;
    await detailDialog.locator('#detail-edit-name').fill(updatedTitle);
    await detailDialog.getByTestId('item-detail-save-edit').click();

    await expect(detailDialog.getByRole('heading', { name: updatedTitle })).toBeVisible();
    await detailDialog.getByRole('button', { name: /Close/i }).first().click();
    await expect(
      page.locator('main').getByRole('heading', { name: updatedTitle }).first()
    ).toBeVisible();

    // Switch back to Regular mode
    await regularBtn.click();
    await expect(regularBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('discover-my-listings-tab')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('auto-lists items directly from uploaded photos in Quick-List and Single Item form', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // 1. Quick-List: upload a named photo with zero text -> auto-extracts card with photo attached
    await openQuickList(page);
    await expect(page.getByTestId('quick-list-photo-button')).toBeVisible();

    await page.getByTestId('quick-list-photo-input').setInputFiles({
      name: 'sony-a7-camera.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });

    await expect(page.getByText(/Extracted Listing Cards \(1\)/i)).toBeVisible();
    await expect(page.getByLabel('Card #1 name')).toHaveValue(/Sony A7 Camera/i);
    await expect(
      page.getByTestId('quick-list-card-0-image-picker').locator('img[src^="/api/uploads/"]')
    ).toHaveCount(1);

    const uniquePhotoTitle = `Auto Photo Sony ${Date.now()}`;
    await page.getByLabel('Card #1 name').fill(uniquePhotoTitle);
    await page.getByRole('button', { name: /Publish 1 Item/i }).click();

    const publishedCard = page.locator('main article', { hasText: uniquePhotoTitle }).first();
    await expect(publishedCard).toBeVisible();
    await expect(publishedCard.locator('img[src^="/api/uploads/"]')).toHaveCount(1);

    // 2. Single Item form: upload photo -> Auto-fill from Photo populates title and description
    await openSingleItemForm(page);
    await expect(page.getByTestId('create-item-autofill-photo')).toHaveCount(0);

    await page.getByTestId('create-item-image-input').setInputFiles({
      name: 'trek-gravel-bike.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });

    const autoFillBtn = page.getByTestId('create-item-autofill-photo');
    await expect(autoFillBtn).toBeVisible();
    await autoFillBtn.click();

    await expect(page.locator('#item-name')).toHaveValue(/Trek Gravel Bike/i);
    await expect(page.locator('#item-category')).toHaveValue('Cycling & Outdoors');
    expect(pageErrors).toEqual([]);
  });

  test('makes Profile & Preferences easy to reach and saves locations via place search or coordinates', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // No separate Preferences icon clutters the top bar — unified in Account / Profile & Settings
    await expect(page.getByTestId('nav-preferences-button')).toHaveCount(0);

    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('account-profile-button').click();
    const profileDialog = page.getByRole('dialog');
    await expect(
      profileDialog.getByRole('heading', { name: /Trader Profile & Settings/i })
    ).toBeVisible();
    await expect(profileDialog.getByTestId('profile-section-nav')).toBeVisible();

    // Appearance & AI settings are unified inside the Profile modal
    const appearanceSection = profileDialog.getByTestId('profile-appearance-ai-section');
    await expect(appearanceSection).toBeVisible();
    await appearanceSection.getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await appearanceSection.getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const configureAiBtn = profileDialog.getByTestId('profile-configure-ai-button');
    await expect(configureAiBtn).toBeVisible();
    await configureAiBtn.click();
    await expect(profileDialog.getByTestId('profile-byo-ai-panel')).toBeVisible();
    await configureAiBtn.click();
    await expect(profileDialog.getByTestId('profile-byo-ai-panel')).toHaveCount(0);

    // Raw manual lat/lng starts collapsed in a native <details>
    await expect(profileDialog.getByTestId('location-manual-coords')).not.toHaveAttribute('open', '');

    // Add a location via city search + quick label preset
    await profileDialog.getByTestId('location-search-input').fill('Auckland');
    await profileDialog.getByTestId('location-suggestion-0').click();
    await expect(profileDialog.getByTestId('location-selected-preview')).toBeVisible();
    await profileDialog.getByTestId('location-preset-studio').click();
    await profileDialog.getByTestId('location-save-button').click();

    const studioRow = profileDialog.locator('[data-testid^="saved-location-row-"]', {
      hasText: 'Auckland, NZ',
    });
    await expect(studioRow).toBeVisible();
    await studioRow.getByRole('button', { name: 'Set default' }).click();
    await expect(studioRow.getByText('Default', { exact: true })).toBeVisible();

    // Add a location by pasting coordinates directly into the search bar
    await profileDialog.getByTestId('location-search-input').fill('40.7128, -74.0060');
    await profileDialog.getByTestId('location-use-pasted-coords').click();
    await profileDialog.getByTestId('location-label-input').fill('NYC Trip');
    await profileDialog.getByTestId('location-area-input').fill('Lower Manhattan');
    await profileDialog.getByTestId('location-save-button').click();
    await expect(
      profileDialog.locator('[data-testid^="saved-location-row-"]', {
        hasText: 'Lower Manhattan',
      })
    ).toBeVisible();

    await profileDialog.getByRole('button', { name: /Close Trader Profile/i }).click();
    await expect(profileDialog).toBeHidden();

    // Discover preference pill shows updated default location and opens Profile straight to Locations
    const discoverPrefBtn = page.getByTestId('discover-preferences-button');
    await expect(discoverPrefBtn).toContainText('Auckland, NZ');
    await discoverPrefBtn.click();
    await expect(profileDialog.getByTestId('profile-locations-section')).toBeVisible();
    await profileDialog.getByRole('button', { name: /Close Trader Profile/i }).click();

    expect(pageErrors).toEqual([]);
  });

  test('opens listing in full-page detail view with URL sync, sticky swap sidebar, and related listings', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    // 1. Signed-out visitor opens a listing -> full-page viewport coverage + URL sync
    const firstCard = page.locator('main article').first();
    await expect(firstCard).toBeVisible();
    await firstCard.getByRole('button', { name: 'Details' }).click();

    const detailDialog = page.locator('dialog[data-size="full"][open]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-topbar')).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-sidebar')).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-signin-cta')).toBeVisible();

    await expect(page).toHaveURL(/\/items\/.+/);
    const box = await detailDialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(1278);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(718);

    await detailDialog.getByTestId('item-detail-back-button').click();
    await expect(detailDialog).toBeHidden();
    await expect(page).toHaveURL(/\/$/);

    // 2. Signed in -> sticky swap sidebar, related listing navigation, and 375px mobile zero-overflow
    await signInAsDemo(page, 'Alice');
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const benCard = page.locator('main article', { hasText: 'Ben Alvarez' }).first();
    await expect(benCard).toBeVisible();
    await benCard.getByRole('button', { name: 'Details' }).click();

    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.locator('#propose-my-item')).toBeVisible();

    const relatedCards = detailDialog.getByTestId('item-detail-related-card');
    if ((await relatedCards.count()) > 0) {
      const initialUrl = page.url();
      await relatedCards.first().click();
      await expect(detailDialog).toBeVisible();
      await expect(page.url()).not.toBe(initialUrl);
    }

    await page.setViewportSize({ width: 375, height: 812 });
    const mobileDetailOverflow = await detailDialog.evaluate((el) => {
      const scroller = el.querySelector('.overflow-y-auto');
      return scroller ? scroller.scrollWidth : el.scrollWidth;
    });
    expect(mobileDetailOverflow).toBeLessThanOrEqual(375);

    await detailDialog.getByTestId('item-detail-back-button').click();
    await expect(detailDialog).toBeHidden();
    expect(pageErrors).toEqual([]);
  });

  test('supports general listings, specified sub-listings, and partial trade proposals end-to-end', async ({
    browser,
  }) => {
    const aliceCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const diegoCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    try {
      const alicePage = await aliceCtx.newPage();
      const diegoPage = await diegoCtx.newPage();
      const pageErrors: Error[] = [];
      alicePage.on('pageerror', (err) => pageErrors.push(err));
      diegoPage.on('pageerror', (err) => pageErrors.push(err));

      // 1. Alice creates a General Listing with an inline Specified Sub-Listing
      await signInAsDemo(alicePage, 'Alice');
      await openSingleItemForm(alicePage);

      await alicePage.getByTestId('scope-general').click();
      await expect(alicePage.getByTestId('scope-general')).toHaveAttribute('aria-pressed', 'true');

      const generalTitle = `General Studio Pool ${Date.now()}`;
      const subOneTitle = `Sub Tripod ${Date.now()}`;
      const subTwoTitle = `Sub Backdrop ${Date.now()}`;

      await alicePage.locator('#item-name').fill(generalTitle);
      await alicePage
        .locator('#item-desc')
        .fill('Umbrella studio lighting pool open to partial offers.');
      await alicePage.getByTestId('add-inline-sub-listing').click();
      await alicePage.getByTestId('inline-sub-listing-name-0').fill(subOneTitle);
      await alicePage.getByRole('button', { name: 'Publish Listing' }).click();

      const generalCard = alicePage
        .locator('article', {
          has: alicePage.getByRole('heading', { name: generalTitle, exact: true }),
        })
        .first();
      await expect(generalCard).toBeVisible();
      await expect(generalCard.getByText(/General/i).first()).toBeVisible();

      // 2. Open Details, verify inline sub-listing, add a second sub-listing, and navigate child <-> parent
      await generalCard.getByRole('button', { name: 'Details' }).click();
      const detailDialog = alicePage.locator('dialog[data-size="full"][open]');
      await expect(detailDialog).toBeVisible();
      await expect(detailDialog.getByTestId('detail-scope-general')).toBeVisible();
      const subSection = detailDialog.getByTestId('detail-sub-listings-section');
      await expect(subSection.getByText(subOneTitle, { exact: true })).toBeVisible();

      await subSection.getByTestId('add-sub-listing-toggle').click();
      await subSection.locator('#sub-listing-name').fill(subTwoTitle);
      await subSection.getByTestId('save-sub-listing-btn').click();
      await expect(subSection.getByText(subTwoTitle, { exact: true })).toBeVisible();

      await subSection.getByRole('button', { name: new RegExp(subTwoTitle) }).click();
      await expect(detailDialog.getByTestId('detail-parent-link')).toBeVisible();
      await detailDialog.getByTestId('detail-parent-link').click();
      await expect(detailDialog.getByTestId('detail-scope-general')).toBeVisible();

      // 3. Diego proposes a Partial / Sub-Offer on Alice's General Listing
      await signInAsDemo(diegoPage, 'Diego');
      await diegoPage.getByTestId('filter-general-scope').click();
      const diegoGeneralCard = diegoPage
        .locator('article', {
          has: diegoPage.getByRole('heading', { name: generalTitle, exact: true }),
        })
        .first();
      await expect(diegoGeneralCard).toBeVisible();
      await diegoGeneralCard.getByRole('button', { name: 'Details' }).click();

      const diegoDialog = diegoPage.locator('dialog[data-size="full"][open]');
      await expect(diegoDialog).toBeVisible();
      const scopeText = `Just the ${subOneTitle} portion`;
      await diegoDialog.locator('#partial-scope-input').fill(scopeText);
      await diegoDialog.getByTestId('send-trade-proposal-btn').click();

      await expect(diegoPage.getByRole('heading', { name: /Your Trades/i })).toBeVisible();
      await expect(diegoPage.getByTestId('trade-partial-badge')).toBeVisible();
      await expect(diegoPage.getByText(scopeText).first()).toBeVisible();

      const bodyText = await diegoPage.locator('body').innerText();
      expect(bodyText).not.toMatch(/\$\d+|\${2,}/);
      expect(pageErrors).toEqual([]);
    } finally {
      await aliceCtx.close();
      await diegoCtx.close();
    }
  });
});
