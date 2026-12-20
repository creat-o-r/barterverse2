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

    // All collaborative UI (Co-Design, Roles, Test Lab, Network, QA on) and node metadata stay hidden in Regular mode
    await expect(page.getByTestId('footer-node-meta')).toHaveCount(0);
    await expect(page.locator('footer')).not.toContainText(/all rights reserved|barterverse\/0\.1/i);
    await expect(page.getByTestId('footer-collab-design')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-growth')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-test')).toHaveCount(0);
    await expect(page.getByTestId('footer-collab-network')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Co-Design' })).toHaveCount(0);

    // Switch to Experiments mode to reveal Open Lab & Network footer tools and node metadata
    await page.getByTestId('ui-mode-experiments').click();
    await expect(page.getByTestId('footer-node-meta')).toBeVisible();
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

    // Switching back to Regular mode hides all collab footer tools, node metadata, and QA pill again
    await page.getByTestId('ui-mode-regular').click();
    await expect(page.getByTestId('footer-node-meta')).toHaveCount(0);
    await expect(page.locator('footer')).not.toContainText(/all rights reserved|barterverse\/0\.1/i);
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
    await accountPopover.getByTestId('account-my-listings-button').click();
    await expect(page.getByRole('heading', { name: /^My Listings$/i })).toBeVisible();
    await expect(page).toHaveURL(/trader=user_alice/);
    await header.getByRole('button', { name: /Discover/i }).click();
    await expect(
      page.getByRole('heading', { name: /Discover Barter Inventory/i })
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
    await singleCard.locator('h2').click();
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
    await expect(page.locator('#quick-list-load-existing')).toBeHidden();
    const loadExistingToggle = page.getByTestId('quick-list-toggle-load-existing');
    await expect(loadExistingToggle).toBeVisible();
    await loadExistingToggle.click();
    await expect(page.locator('#quick-list-load-existing')).toBeVisible();
    await page.getByRole('button', { name: 'Close load existing listing panel' }).click();
    await expect(page.locator('#quick-list-load-existing')).toBeHidden();
    await page.getByRole('button', { name: /Fill Example/i }).click();
    await page.getByRole('button', { name: /Extract Cards/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \(4\)/i)).toBeVisible();
    await expect(page.getByTestId('quick-list-project-toggle')).not.toBeChecked();

    const chatInput = page.locator('#quick-list-chat-input');
    await chatInput.fill('Rename card #1 to Keychron Q1 Pro, add shipping, and remove card #4');
    await chatInput.press('Enter');

    await expect(page.getByText(/Extracted Listing Cards \(3\)/i)).toBeVisible();
    await page.getByRole('button', { name: 'Remove Card #3' }).click();
    await page.getByRole('button', { name: 'Remove Card #2' }).click();

    await expect(page.getByText(/Extracted Listing Cards \(1\)/i)).toBeVisible();
    await expect(page.getByLabel('Card #1 item')).toHaveValue('Keychron Q1 Pro');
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

    await expect(page.getByLabel('Card #1 item')).toHaveValue(uniqueTitle);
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

    // Dedicated My Listings hub + inline Edit Details (both direct Edit button and Details -> Edit Details)
    await page.getByTestId('discover-my-listings-tab').click();
    await expect(page.getByTestId('my-listings-summary')).toBeVisible();
    await expect(page.getByTestId('my-listings-summary').getByText(/My Offers \(/i)).toBeVisible();
    await expect(page.getByTestId('my-listings-summary').getByText(/My Wants \(/i)).toBeVisible();

    const firstMyCard = page.locator('article').first();
    await expect(firstMyCard.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(firstMyCard.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
    await firstMyCard.locator('h2').click();
    const detailDialog = page.getByRole('dialog');
    await detailDialog.getByTestId('item-detail-edit-button').click();
    await expect(detailDialog.getByTestId('item-detail-edit-form')).toBeVisible();

    const updatedTitle = `Experiments Edited Listing ${Date.now()}`;
    await detailDialog.locator('#detail-edit-name').fill(updatedTitle);
    await detailDialog.getByTestId('item-detail-save-edit').click();

    await expect(detailDialog.getByRole('heading', { name: updatedTitle })).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-edit-button')).toBeVisible();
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
    await expect(page.getByLabel('Card #1 item')).toHaveValue(/Sony A7 Camera/i);
    await expect(
      page.getByTestId('quick-list-card-0-image-picker').locator('img[src^="/api/uploads/"]')
    ).toHaveCount(1);

    const uniquePhotoTitle = `Auto Photo Sony ${Date.now()}`;
    await page.getByLabel('Card #1 item').fill(uniquePhotoTitle);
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

  test('edits existing listings, adds multiple locations and saved places, and bulk-updates locations in Regular UI', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // Create a fresh listing via Single Item form
    const originalTitle = `E2E Editable Gear ${Date.now()}`;
    await openSingleItemForm(page);
    await page.locator('#item-name').fill(originalTitle);
    await page.locator('#item-desc').fill('Initial description before edit.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    const card = page.locator('article', { hasText: originalTitle }).first();
    await expect(card).toBeVisible();

    // Open item details via clicking the card (no Edit/Details buttons on cards)
    await expect(card.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
    await card.locator('h2').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('item-detail-topbar-edit-button')).toBeVisible();
    await dialog.getByTestId('item-detail-topbar-edit-button').click();
    await expect(dialog.getByTestId('item-detail-edit-form')).toBeVisible();

    const editedTitle = `E2E Edited Gear ${Date.now()}`;
    await dialog.locator('#detail-edit-name').fill(editedTitle);
    await dialog.locator('#detail-edit-desc').fill('Updated description with two meetup spots.');

    // Add a custom meetup location
    await dialog.getByTestId('item-detail-locations-custom-input').fill('Ferry Building, SF');
    await dialog.getByTestId('item-detail-locations-add-custom').click();
    await expect(dialog.getByTestId('item-detail-locations-list')).toContainText('Ferry Building, SF');

    // Save a new reusable place inline and attach it
    await dialog.getByTestId('item-detail-locations-toggle-new-place').click();
    await dialog.getByTestId('item-detail-locations-new-label').fill('Potrero Studio');
    await dialog.getByTestId('item-detail-locations-new-area').fill('Potrero Hill, SF');
    await dialog.getByTestId('item-detail-locations-save-new-place').click();
    await expect(dialog.getByTestId('item-detail-locations-list')).toContainText('Potrero Hill, SF');

    await dialog.getByTestId('item-detail-save-edit').click();
    await expect(dialog.getByRole('heading', { name: editedTitle })).toBeVisible();
    await expect(dialog.getByTestId('item-detail-locations-display')).toContainText('Ferry Building, SF');
    await expect(dialog.getByTestId('item-detail-locations-display')).toContainText('Potrero Hill, SF');
    await dialog.getByRole('button', { name: /Close/i }).first().click();

    // Persist across reload and check multi-location card summary
    await page.reload();
    const editedCard = page.locator('article', { hasText: editedTitle }).first();
    await expect(editedCard).toBeVisible();
    await expect(editedCard).toContainText(/\+\d+ more/);

    // Filter to My Items and bulk-add a location
    await page.getByTestId('discover-my-items-pill').click();
    await page.getByTestId('bulk-locations-toggle').click();
    await expect(page.getByTestId('bulk-locations-panel')).toBeVisible();
    await page.getByTestId('bulk-locations-custom-input').fill('Castro Station, SF');
    await page.getByTestId('bulk-locations-add-custom').click();
    await page.getByTestId('bulk-locations-apply').click();

    await expect(page.getByTestId('bulk-locations-panel')).toBeHidden();
    await editedCard.locator('h2').click();
    await expect(page.getByRole('dialog').getByTestId('item-detail-locations-display')).toContainText(
      'Castro Station, SF'
    );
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

  test('dynamically filters listings by trader only when a trader profile is clicked', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');
    await expect(page.locator('main article').first()).toBeVisible();

    // Trader filter UI is hidden initially
    await expect(page.getByTestId('active-trader-banner')).toHaveCount(0);
    await expect(page.getByTestId('active-trader-filter-chip')).toHaveCount(0);

    // Click trader name on a Discover card (Diego Morales)
    await page.getByRole('searchbox').fill('Velvet Sofa');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const diegoCard = page.locator('main article', { hasText: 'Diego Morales' }).first();
    await expect(diegoCard).toBeVisible();
    await diegoCard.getByTestId('card-trader-button').click();

    const banner = page.getByTestId('active-trader-banner');
    const chip = page.getByTestId('active-trader-filter-chip');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Diego Morales');
    await expect(banner).toContainText(/Product designer trading furniture/i);
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('Trader: Diego Morales');
    await expect(page).toHaveURL(/trader=user_diego/);

    // Every visible card belongs to Diego Morales
    const traderButtons = page.getByTestId('card-trader-button');
    const diegoCount = await traderButtons.count();
    expect(diegoCount).toBeGreaterThan(0);
    for (let i = 0; i < diegoCount; i++) {
      await expect(traderButtons.nth(i)).toContainText('Diego Morales');
    }

    // Filter persists across reload via ?trader= URL param
    await page.reload();
    await expect(page.getByTestId('active-trader-banner')).toContainText('Diego Morales');
    await expect(page.getByTestId('active-trader-filter-chip')).toContainText(
      'Trader: Diego Morales'
    );

    // Clear trader filter via banner button
    await page.getByTestId('clear-trader-filter').click();
    await expect(page.getByTestId('active-trader-banner')).toHaveCount(0);
    await expect(page.getByTestId('active-trader-filter-chip')).toHaveCount(0);
    await expect(page).not.toHaveURL(/trader=/);
    await expect(page.locator('main article', { hasText: 'Alice Chen' }).first()).toBeVisible();

    // Filter from inside Item Detail modal -> View trader listings
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const benCard = page.locator('main article', { hasText: 'Ben Alvarez' }).first();
    await expect(benCard).toBeVisible();
    await benCard.locator('h2').click();

    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog.getByTestId('item-detail-filter-trader')).toBeVisible();
    await detailDialog.getByTestId('item-detail-filter-trader').click();

    await expect(detailDialog).toBeHidden();
    await expect(page.getByTestId('active-trader-banner')).toContainText('Ben Alvarez');
    await expect(page).toHaveURL(/trader=user_ben/);

    const benTraderButtons = page.getByTestId('card-trader-button');
    await expect(benTraderButtons.first()).toContainText('Ben Alvarez');
    const benCount = await benTraderButtons.count();
    expect(benCount).toBeGreaterThan(0);
    for (let i = 0; i < benCount; i++) {
      await expect(benTraderButtons.nth(i)).toContainText('Ben Alvarez');
    }

    // Clear via removable filter chip
    await page.getByTestId('active-trader-filter-chip').click();
    await expect(page.getByTestId('active-trader-banner')).toHaveCount(0);
    await expect(page.getByTestId('active-trader-filter-chip')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('manages projects end-to-end: directory filtering, create, add listings without duplicates, item details, edit, and delete', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('account-menu-popover').getByRole('button', { name: /My Projects/i }).click();

    await expect(
      page.getByRole('heading', { name: /Projects & Community Pools/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Quick-List Bundle/i })).toHaveCount(0);
    await expect(page.getByText('Bay Area Studio Build Collective').first()).toBeVisible();

    // Create a new private project via the modal
    const projectName = `E2E Swap Bundle ${Date.now()}`;
    await page.getByTestId('new-project-button').click();
    const formDialog = page.getByRole('dialog');
    await expect(formDialog.getByTestId('project-form-modal')).toBeVisible();
    await formDialog.getByLabel(/^Project\b/i).fill(projectName);
    await formDialog.getByLabel(/Goal or description/i).fill('Curated gear bundle for weekend trade.');
    await formDialog.getByRole('radio', { name: /Private/i }).check();
    await formDialog.getByTestId('project-form-submit').click();

    await expect(formDialog).toBeHidden();
    await expect(page.getByRole('heading', { name: projectName })).toBeVisible();
    await expect(page.getByTestId('project-active-description')).toHaveText(
      'Curated gear bundle for weekend trade.'
    );

    // Add a listing via the multi-select picker and confirm it is excluded on reopen
    await page.getByTestId('project-add-listings-button').click();
    const addDialog = page.getByRole('dialog');
    await expect(addDialog.getByTestId('project-add-items-modal')).toBeVisible();
    const firstCheckbox = addDialog.locator('input[type="checkbox"]').first();
    const addedItemName = await addDialog.locator('label p.font-bold').first().innerText();
    await firstCheckbox.check();
    await addDialog.getByTestId('project-add-items-submit').click();

    await expect(addDialog).toBeHidden();
    const itemCard = page.getByTestId('project-item-card').filter({ hasText: addedItemName }).first();
    await expect(itemCard).toBeVisible();

    await page.getByTestId('project-add-listings-button').click();
    const reopenDialog = page.getByRole('dialog');
    await expect(reopenDialog.getByText(addedItemName, { exact: true })).toHaveCount(0);
    await reopenDialog.getByRole('button', { name: /Close/i }).first().click();

    // Open item details from project card
    await itemCard.getByRole('button', { name: /View details for/i }).click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog.getByRole('heading', { name: addedItemName })).toBeVisible();
    await detailDialog.getByRole('button', { name: /Close/i }).first().click();

    // Edit project name and description
    const renamedProject = `${projectName} Updated`;
    await page.getByTestId('project-edit-button').click();
    const editDialog = page.getByRole('dialog');
    await editDialog.getByLabel(/^Project\b/i).fill(renamedProject);
    await editDialog.getByLabel(/Goal or description/i).fill('Updated swap goals.');
    await editDialog.getByTestId('project-form-submit').click();

    await expect(editDialog).toBeHidden();
    await expect(page.getByRole('heading', { name: renamedProject })).toBeVisible();
    await expect(page.getByTestId('project-active-description')).toHaveText('Updated swap goals.');

    // Zero currency symbols on Projects page
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\$\d+|\${2,}/);

    // Mobile scroll check: directory list must not trap vertical scroll on narrow viewports
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('header.bv-header')).not.toHaveClass(/is-wide/);
    const mobileListStyles = await page.evaluate(() => {
      const el = document.querySelector('.bv-project-list-scroll');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        overflowY: cs.overflowY,
        overscrollBehaviorY: cs.overscrollBehaviorY,
        docScrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(mobileListStyles).not.toBeNull();
    expect(mobileListStyles?.overflowY).toBe('visible');
    expect(mobileListStyles?.overscrollBehaviorY).not.toBe('contain');
    expect(mobileListStyles?.docScrollWidth ?? 999).toBeLessThanOrEqual(375);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolledY = await page.evaluate(() => window.scrollY);
    expect(scrolledY).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: /Listings in this project/i })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });

    // Delete project via confirmation modal
    await page.getByTestId('project-delete-button').click();
    const deleteDialog = page.getByRole('dialog');
    await expect(deleteDialog.getByTestId('project-delete-modal')).toBeVisible();
    await deleteDialog.getByTestId('project-delete-confirm').click();

    await expect(deleteDialog).toBeHidden();
    await expect(page.getByRole('heading', { name: renamedProject })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('makes Max Distance easy to adjust in Discover, Matches, and Profile with zero mobile overflow', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // 1. Discover: 1-click Distance trigger, preset chips, slider, and Save as default
    const discoverTrigger = page.getByTestId('discover-distance-trigger');
    await expect(discoverTrigger).toContainText('Distance: Any');
    await discoverTrigger.click();

    const discoverPanel = page.getByTestId('discover-distance-panel');
    await expect(discoverPanel).toBeVisible();
    await page.getByTestId('discover-distance-preset-50').click();
    await expect(discoverTrigger).toContainText('Within 50 km');
    await expect(page.getByTestId('discover-distance-badge')).toContainText('Within 50 km');

    // Adjust slider to 100 km (stop index 5) and save as default
    await page.getByTestId('discover-distance-slider').fill('5');
    await expect(discoverTrigger).toContainText('Within 100 km');

    await page.getByTestId('discover-distance-save-default').click();

    // 2. Matches: opens with persisted 100 km radius and updates live on preset click
    await page.getByRole('button', { name: /Matches & Cycles/i }).first().click();
    const matchesTrigger = page.getByTestId('matches-distance-trigger');
    await expect(matchesTrigger).toContainText('Radius: 100 km');

    await matchesTrigger.click();
    await expect(page.getByTestId('matches-distance-panel')).toBeVisible();

    await page.getByTestId('matches-distance-preset-any').click();
    await expect(matchesTrigger).toContainText('Radius: Any');

    // Persists across reload
    await page.reload();
    await page.getByRole('button', { name: /Matches & Cycles/i }).first().click();
    await expect(page.getByTestId('matches-distance-trigger')).toContainText('Radius: Any');

    // Restore 25 km via Matches preset for clean state
    await page.getByTestId('matches-distance-trigger').click();
    await page.getByTestId('matches-distance-preset-25').click();
    await expect(page.getByTestId('matches-distance-trigger')).toContainText('Radius: 25 km');

    // 3. Mobile 375px layout check with Distance trigger (revealed via Filters on mobile)
    await page.getByRole('button', { name: 'Discover' }).first().click();
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId('discover-distance-trigger')).toBeHidden();
    await page.getByTestId('discover-filters-toggle').click();
    await page.getByTestId('discover-distance-trigger').click();
    await expect(page.getByTestId('discover-distance-panel')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(overflow).toBeLessThanOrEqual(375);

    expect(pageErrors).toEqual([]);
  });

  test('collapses secondary filters on mobile while keeping search and active chips visible', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator('main article').first()).toBeVisible();

    const initialOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(initialOverflow).toBeLessThanOrEqual(375);

    // Secondary filters, distance trigger, and active chips start collapsed/hidden on mobile
    await expect(page.getByTestId('discover-quick-pills')).toBeHidden();
    await expect(page.getByTestId('discover-distance-trigger')).toBeHidden();
    await expect(page.getByTestId('discover-filters-panel')).toHaveCount(0);
    await expect(page.getByTestId('mobile-active-filters')).toHaveCount(0);

    // Expand Filters panel
    const filtersToggle = page.getByTestId('discover-filters-toggle');
    await filtersToggle.click();
    await expect(page.getByTestId('discover-quick-pills')).toBeVisible();
    await expect(page.getByTestId('discover-distance-trigger')).toBeVisible();
    await expect(page.getByTestId('discover-filters-panel')).toBeVisible();

    await page.getByTestId('discover-quick-pills').getByRole('button', { name: 'Wants' }).click();
    await page.locator('#discover-mobile-sort').selectOption('highest_rated');

    // Collapse Filters panel -> active count & chips appear
    await filtersToggle.click();
    await expect(page.getByTestId('discover-quick-pills')).toBeHidden();
    await expect(page.getByTestId('discover-distance-trigger')).toBeHidden();
    await expect(filtersToggle).toContainText('Filters (2)');

    const mobileChips = page.getByTestId('mobile-active-filters');
    await expect(mobileChips).toBeVisible();
    await expect(mobileChips.getByRole('button', { name: /Remove Wants filter/i })).toBeVisible();
    await expect(mobileChips.getByRole('button', { name: /Reset sort Highest Rated/i })).toBeVisible();

    // Remove Wants chip directly from mobile active strip
    await mobileChips.getByRole('button', { name: /Remove Wants filter/i }).click();
    await expect(filtersToggle).toContainText('Filters (1)');
    await expect(mobileChips.getByRole('button', { name: /Remove Wants filter/i })).toHaveCount(0);

    // Click a trader on a card -> compact banner and removable mobile trader chip appear
    const firstTraderBtn = page.getByTestId('card-trader-button').first();
    await expect(firstTraderBtn).toBeVisible();
    const traderName = (await firstTraderBtn.locator('span').first().innerText()).trim();
    await firstTraderBtn.click();

    await expect(page.getByTestId('active-trader-banner')).toContainText(traderName);
    await expect(page.getByTestId('mobile-active-trader-chip')).toContainText(`Trader: ${traderName}`);

    const activeOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(activeOverflow).toBeLessThanOrEqual(375);

    await page.getByTestId('mobile-active-trader-chip').click();
    await expect(page.getByTestId('active-trader-banner')).toHaveCount(0);
    await expect(page.getByTestId('mobile-active-trader-chip')).toHaveCount(0);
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
    await firstCard.locator('h2').click();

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
    await benCard.locator('h2').click();

    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-topbar-edit-button')).toHaveCount(0);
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
      await generalCard.locator('h2').click();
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
      await diegoGeneralCard.locator('h2').click();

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

  test('provides always-available About & Help guide from footer', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    await expect(page.locator('nav')).toHaveCount(1);
    await expect(page.getByTestId('footer-info')).toBeVisible();

    await page.getByTestId('footer-info').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'How BarterVerse Works' })).toBeVisible();
    await expect(dialog.getByText(/List lots of wants & lots of offers/i)).toBeVisible();
    await expect(dialog.getByText(/3-Way Loop/i)).toBeVisible();
    await expect(dialog.getByTestId('help-cta-quick-list')).toBeVisible();

    const firstFaq = dialog.locator('details.bv-faq-item').first();
    await expect(firstFaq).not.toHaveAttribute('open');
    await firstFaq.locator('summary').getByText(/Why aren't I seeing many matches yet/i).click();
    await expect(firstFaq).toHaveAttribute('open', '');

    // Zero currency symbols and zero value-tier leaks in modal text
    const dialogText = await dialog.innerText();
    expect(dialogText).not.toMatch(/\$\d+|\${2,}/);
    expect(dialogText).not.toMatch(/Swap Tier|Estimated Value Tier/i);

    // Mobile 375px zero-overflow check (open dialog and closed page footer)
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('header.bv-header')).not.toHaveClass(/is-wide/);
    const mobileDialogOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(mobileDialogOverflow).toBeLessThanOrEqual(375);

    await dialog.getByRole('button', { name: 'Close How BarterVerse Works' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('footer-info')).toBeVisible();
    const mobilePageOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(mobilePageOverflow).toBeLessThanOrEqual(375);
    expect(pageErrors).toEqual([]);
  });

  test('uses Alias instead of real name during signup and profile editing', async ({
    page,
  }) => {
    const uniqueEmail = `alias-${Date.now()}@example.com`;
    const initialAlias = 'CedarFox-88';
    const updatedAlias = 'MossOwl-99';

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    // Open Sign In modal and switch to Create Account
    await page.getByRole('button', { name: 'Sign In' }).first().click();
    const authDialog = page.getByRole('dialog');
    await authDialog.getByRole('button', { name: 'Create Account' }).click();

    const aliasInput = authDialog.getByLabel('Alias');
    await expect(aliasInput).toBeVisible();
    await expect(aliasInput).toHaveAttribute('autocomplete', 'nickname');
    await expect(aliasInput).toHaveAttribute('name', 'alias');
    await expect(authDialog.getByText(/Full name|Callsign/i)).toHaveCount(0);
    await expect(authDialog.locator('input[placeholder*="Ada Lovelace"]')).toHaveCount(0);

    // Sign up with an alias
    await aliasInput.fill(initialAlias);
    await authDialog.getByLabel('Email').fill(uniqueEmail);
    await authDialog.getByLabel('Password', { exact: true }).fill('securepass123');
    await authDialog.locator('form button[type="submit"]').click();
    await expect(authDialog).toBeHidden();

    // Open Account menu -> Profile & Settings
    await page.getByTestId('account-menu-button').click();
    await expect(page.getByTestId('account-menu-popover').getByText(initialAlias)).toBeVisible();
    await page.getByTestId('account-profile-button').click();

    const profDialog = page.getByRole('dialog');
    const profAliasInput = profDialog.getByLabel('Alias');
    await expect(profAliasInput).toBeVisible();
    await expect(profAliasInput).toHaveAttribute('autocomplete', 'nickname');
    await expect(profAliasInput).toHaveValue(initialAlias);
    await expect(profDialog.getByText(/Display Name|Callsign/i)).toHaveCount(0);

    // Update alias and save
    await profAliasInput.fill(updatedAlias);
    await profDialog.getByRole('button', { name: /Save Preferences/i }).click();
    await expect(profDialog).toBeHidden();

    // Reload and verify updated alias persists in account menu
    await page.reload();
    await page.getByTestId('account-menu-button').click();
    await expect(page.getByTestId('account-menu-popover').getByText(updatedAlias)).toBeVisible();
  });

  test('autosaves Quick-List sessions and supports persistent Save as Draft, Resume, and Publish', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signInAsDemo(page, 'Alice');
    await openQuickList(page);

    const draftName = `E2E Saved Draft ${Date.now()}`;
    const publishedName = `${draftName} Ready`;

    // 1. Extract a card in Quick-List and verify autosave survives tab switch & reload
    await page
      .locator('#quick-list-chat-input')
      .fill(`Offering a ${draftName} in good condition`);
    await page.getByRole('button', { name: /Extract Cards/i }).click();
    await expect(page.getByText(/Extracted Listing Cards \(1\)/i)).toBeVisible();
    await page.getByLabel('Card #1 item').fill(draftName);
    await expect(page.getByTestId('quick-list-autosave-status')).toBeVisible();

    // Switch to Discover and back
    await page.getByTestId('primary-nav-list').getByRole('button', { name: /Discover/i }).click();
    await expect(page.getByRole('heading', { name: /Discover Barter Inventory/i })).toBeVisible();
    await openQuickList(page);
    await expect(page.getByLabel('Card #1 item')).toHaveValue(draftName);

    // Reload page and return to Quick-List
    await page.reload();
    await openQuickList(page);
    await expect(page.getByLabel('Card #1 item')).toHaveValue(draftName);

    // 2. Save as Draft -> appears in Saved Drafts panel, autosave cleared
    await page.getByTestId('quick-list-save-draft').click();
    const savedPanel = page.getByTestId('saved-drafts-panel');
    await expect(savedPanel).toBeVisible();
    await expect(savedPanel.getByText(draftName, { exact: true })).toBeVisible();
    await expect(page.getByText(/Extracted Listing Cards \(0\)/i)).toBeVisible();

    // 3. Resume in Quick-List -> edit name -> Publish
    await savedPanel.getByRole('button', { name: /Resume in Quick-List/i }).first().click();
    await expect(page.getByText('Saved Draft', { exact: true })).toBeVisible();
    await page.getByLabel('Card #1 item').fill(publishedName);
    await page.getByRole('button', { name: /Publish 1 Item/i }).click();

    await expect(page.getByText(publishedName).first()).toBeVisible();

    // Verify removed from Saved Drafts
    await openQuickList(page);
    await expect(page.getByText(publishedName)).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('autosaves Single Item form across mode switches and supports Save as Draft with empty description', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signInAsDemo(page, 'Alice');
    await openSingleItemForm(page);

    const draftTitle = `E2E Form Draft ${Date.now()}`;
    await page.locator('#item-name').fill(draftTitle);

    // Switch to Quick-List and back to verify local autosave
    await page.getByRole('tab', { name: /Quick-List \(AI\)/i }).click();
    await page.getByRole('tab', { name: /Single Item/i }).click();
    await expect(page.locator('#item-name')).toHaveValue(draftTitle);

    // Save as Draft with empty description
    await page.getByTestId('create-item-save-draft').click();
    const savedPanel = page.getByTestId('saved-drafts-panel');
    await expect(savedPanel).toBeVisible();
    const draftCard = savedPanel.locator('[data-testid^="saved-draft-card-"]', {
      hasText: draftTitle,
    });
    await expect(draftCard).toBeVisible();
    await expect(draftCard.getByText('Needs description')).toBeVisible();

    // Edit in Form -> add description -> Publish Listing
    await draftCard.getByRole('button', { name: /Edit in Form/i }).click();
    await expect(page.getByTestId('single-item-editing-draft-banner')).toBeVisible();
    await page.locator('#item-desc').fill('Now completed and ready to barter.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(draftTitle).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('generates relevant candidate images for general listings and persists selected ones', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');
    await openSingleItemForm(page);

    // Hidden when Specific Listing is selected
    await expect(page.getByTestId('create-item-open-image-gen')).toHaveCount(0);

    // Visible once switched to General Listing
    await page.getByTestId('scope-general').click();
    const openGenBtn = page.getByTestId('create-item-open-image-gen');
    await expect(openGenBtn).toBeVisible();

    const poolTitle = `Generated Visual Pool ${Date.now()}`;
    await page.locator('#item-name').fill(poolTitle);
    await page.locator('#item-desc').fill('General lighting and studio gear pool.');
    await page.getByTestId('add-inline-sub-listing').click();
    await page.getByTestId('inline-sub-listing-name-0').fill('Softbox Diffuser');

    await openGenBtn.click();
    const genPanel = page.getByTestId('create-item-image-gen-panel');
    await expect(genPanel).toBeVisible();

    await genPanel.getByTestId('create-item-style-flat_lay').check();
    await genPanel.getByTestId('create-item-count-3').check();
    await genPanel.getByTestId('create-item-image-hint').fill('bright tabletop');
    await genPanel.getByTestId('create-item-generate-images-btn').click();

    const grid = genPanel.getByTestId('create-item-generated-grid');
    await expect(grid).toBeVisible();
    await expect(grid.locator('img')).toHaveCount(3);

    // Select 2 of the 3 candidates and attach them
    await grid.getByTestId('create-item-gen-select-0').check();
    await grid.getByTestId('create-item-gen-select-2').check();
    const applyBtn = grid.getByTestId('create-item-apply-selected-images');
    await expect(applyBtn).toContainText('Add Selected (2)');
    await applyBtn.click();

    await expect(page.getByTestId('create-item-image-picker').getByText('(2/5)')).toBeVisible();

    await page.getByRole('button', { name: 'Publish Listing' }).click();
    const createdCard = page
      .locator('article', {
        has: page.getByRole('heading', { name: poolTitle, exact: true }),
      })
      .first();
    await expect(createdCard).toBeVisible();
    await createdCard.locator('h2').click();

    const detailDialog = page.locator('dialog[data-size="full"][open]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-photo-counter')).toHaveText('1 / 2');
    await expect(detailDialog.getByTestId('item-detail-open-image-gen')).toBeVisible();

    const bodyText = await detailDialog.innerText();
    expect(bodyText).not.toMatch(/\$\d+|\${2,}/);
    expect(pageErrors).toEqual([]);
  });

  test('decouples return-wants from offer listings into standalone Want prompts and cards', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');
    await openSingleItemForm(page);

    // 1. Embedded "What would you take in return?" section is NOT inside the Single Item form
    await expect(page.getByText(/What would you take in return\?/i)).toHaveCount(0);
    await expect(page.locator('#desired-summary')).toHaveCount(0);
    await expect(page.getByText(/Linked Return-Want Cards/i)).toHaveCount(0);

    // 2. Publish an offer_trade listing -> post-publish Want prompt appears on Discover
    const offerTitle = `Standalone Offer Synth ${Date.now()}`;
    await page.locator('#item-name').fill(offerTitle);
    await page.locator('#item-desc').fill('Compact analog synthesizer in great working order.');
    await page.getByRole('button', { name: 'Publish Listing' }).click();

    await expect(page.getByText(offerTitle).first()).toBeVisible();
    const promptBanner = page.getByTestId('post-publish-want-prompt');
    await expect(promptBanner).toBeVisible();
    await expect(promptBanner.getByText(/What would you take in return\?/i)).toBeVisible();

    const bannerText = await promptBanner.innerText();
    expect(bannerText).not.toMatch(/\$\d+|\${2,}/);

    // 3. Quick-add a standalone Want listing directly from the prompt
    const wantTitle = `Studio Monitors ${Date.now()}`;
    await promptBanner.getByTestId('want-prompt-quick-input').fill(wantTitle);
    await promptBanner.getByTestId('want-prompt-quick-submit').click();
    await expect(promptBanner.getByTestId('want-prompt-added-list')).toContainText(wantTitle);

    // 4. Offer Detail has no embedded return preference summary input and offers Add Want Listing
    const offerCard = page
      .locator('article', {
        has: page.getByRole('heading', { name: offerTitle, exact: true }),
      })
      .first();
    await expect(offerCard).toBeVisible();
    await offerCard.locator('h2').click();

    const detailDialog = page.locator('dialog[data-size="full"][open]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByTestId('item-detail-want-prompt')).toBeVisible();

    await detailDialog.getByRole('button', { name: 'Edit' }).first().click();
    await expect(detailDialog.locator('#detail-edit-desired')).toHaveCount(0);
    await detailDialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    await detailDialog.getByTestId('item-detail-add-want-btn').click();
    await expect(page.getByRole('heading', { name: 'List Something' })).toBeVisible();
    await expect(page.getByTestId('intent-want')).toHaveAttribute('aria-pressed', 'true');

    // 5. Quick-List extracts wants as standalone Want cards with no embedded Linked Return-Wants
    await page.getByRole('tab', { name: /Quick-List \(AI\)/i }).click();
    await page
      .locator('#quick-list-chat-input')
      .fill('Offering a Keychron Q1 mechanical keyboard and looking for studio monitors');
    await page.getByRole('button', { name: /Extract Cards/i }).click();

    await expect(page.getByText(/Extracted Listing Cards \(2\)/i)).toBeVisible();
    await expect(page.getByText('Linked Return-Wants')).toHaveCount(0);
    await expect(page.getByLabel('Card #2 item')).toHaveValue(/studio monitors/i);
    await expect(page.getByLabel('Card #2 intent')).toHaveValue('want');

    expect(pageErrors).toEqual([]);
  });

  test('preserves in-flight Quick-List extraction across navigation and links back from AI Activity', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    let releaseParse: () => void = () => {};
    const parseGate = new Promise<void>((resolve) => {
      releaseParse = resolve;
    });
    let markParseStarted: () => void = () => {};
    const parseStarted = new Promise<void>((resolve) => {
      markParseStarted = resolve;
    });

    await page.route('**/api/quick-list/parse', async (route) => {
      markParseStarted();
      await parseGate;
      await route.continue();
    });

    try {
      await signInAsDemo(page, 'Alice');
      await openQuickList(page);

      await page.getByRole('button', { name: /Fill Example/i }).click();
      await page.getByRole('button', { name: /Extract Cards/i }).click();
      await parseStarted;

      // Click away while extraction is in flight
      await page.getByRole('button', { name: 'Discover' }).click();
      await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeHidden();

      // Nav Quick-List button signals active extraction and AI Status badge shows running task
      await expect(page.getByTestId('nav-quick-list-submit')).toHaveAttribute(
        'aria-label',
        /extracting/i
      );
      const badge = page.getByTestId('ai-status-badge');
      const popover = page.getByTestId('ai-status-popover');
      await badge.click();
      await expect(popover).toBeVisible();
      await popover.getByTestId('ai-activity-open-quick_list').first().click();

      // Back on Quick-List; now release the intercepted parse and confirm cards arrive intact
      await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeVisible();
      releaseParse();
      await expect(page.getByText(/Extracted Listing Cards \(4\)/i)).toBeVisible();

      // Click away again while unpublished drafts exist -> draft badge shows 4 & Recent Activity links back
      await page.getByRole('button', { name: 'Discover' }).click();
      await expect(page.getByTestId('nav-quick-list-draft-count')).toHaveText('4');
      await badge.click();
      await expect(popover).toBeVisible();
      await popover.getByTestId('ai-activity-open-quick_list').first().click();
      await expect(page.getByRole('heading', { name: /Conversational Quick-List/i })).toBeVisible();
      await expect(page.getByText(/Extracted Listing Cards \(4\)/i)).toBeVisible();

      expect(pageErrors).toEqual([]);
    } finally {
      releaseParse();
      await page.unroute('**/api/quick-list/parse');
    }
  });

  test('supports Make Offer with existing or new offer listings while browsing and inside listing details', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const ts = Date.now();
    const browseNewOfferTitle = `Browse Offer Mic ${ts}`;
    const detailNewOfferTitle = `Detail Offer Stand ${ts}`;

    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsDemo(page, 'Alice');

    // 1. Browse -> Make Offer (Existing listing)
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const benCard = page
      .locator('main article', { hasText: 'Ben Alvarez' })
      .filter({ has: page.getByTestId('card-make-offer-button') })
      .first();
    await expect(benCard).toBeVisible();
    await benCard.getByTestId('card-make-offer-button').click();

    const offerDialog = page.locator('dialog[open]');
    await expect(offerDialog.getByTestId('make-offer-target-summary')).toBeVisible();
    await expect(offerDialog.getByTestId('proposal-stage-yours')).toBeVisible();
    await expect(offerDialog.getByTestId('make-offer-view-details')).toBeVisible();
    await expect(offerDialog.getByTestId('offer-source-existing')).toBeChecked();
    await expect(offerDialog.locator('#browse-offer-propose-my-item')).toBeVisible();

    // Progressive disclosure starts collapsed on specific listings
    const partialDisclosure = offerDialog.getByTestId('partial-offer-disclosure');
    await expect(partialDisclosure).toBeVisible();
    await expect(partialDisclosure).not.toHaveAttribute('open', '');

    // Select an offer card and verify live Swap Stage reflects it
    const offerCards = offerDialog.getByTestId('existing-offer-card');
    expect(await offerCards.count()).toBeGreaterThan(0);
    if ((await offerCards.count()) > 1) {
      await offerCards.nth(1).click();
    }

    // 1-click starter chip populates the message box
    await offerDialog.getByTestId('proposal-note-chip').first().click();
    await expect(offerDialog.locator('#browse-offer-propose-notes')).toHaveValue(
      /Interested in swapping!/
    );

    const existingNote = `Existing browse offer note ${ts}`;
    await offerDialog.locator('#browse-offer-propose-notes').fill(existingNote);

    // Zero horizontal overflow at 375px mobile width
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileOfferOverflow = await offerDialog.evaluate((el) => {
      const scroller = el.querySelector('.overflow-y-auto');
      return scroller ? scroller.scrollWidth : el.scrollWidth;
    });
    expect(mobileOfferOverflow).toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1280, height: 720 });

    await offerDialog.getByTestId('send-trade-proposal-btn').click();

    await expect(page.getByRole('heading', { name: /Your Trades/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Swap: Licensed Electrician Wiring Service/i })
    ).toBeVisible();

    const tradesRes = await page.request.get('/api/trades');
    expect(tradesRes.status()).toBe(200);
    const tradesJson = (await tradesRes.json()) as { trades: Array<{ notes?: string }> };
    expect(tradesJson.trades.some((t) => t.notes === existingNote)).toBe(true);

    // 2. Browse -> Make Offer (New listing)
    await page.getByRole('button', { name: 'Discover' }).click();
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const browseTargetCard = page
      .locator('main article', { hasText: 'Ben Alvarez' })
      .filter({ has: page.getByTestId('card-make-offer-button') })
      .first();
    await expect(browseTargetCard).toBeVisible();
    await browseTargetCard.getByTestId('card-make-offer-button').click();

    await expect(offerDialog.getByTestId('make-offer-target-summary')).toBeVisible();
    await offerDialog.getByTestId('offer-source-new').locator('..').click();
    await expect(offerDialog.getByTestId('offer-source-new')).toBeChecked();
    await offerDialog.getByTestId('new-offer-name').fill(browseNewOfferTitle);
    await expect(offerDialog.getByTestId('proposal-stage-yours')).toContainText(browseNewOfferTitle);
    await offerDialog
      .getByTestId('new-offer-description')
      .fill('Condenser mic with shock mount, ready to trade.');
    await offerDialog.getByTestId('send-trade-proposal-btn').click();

    await expect(page.getByRole('heading', { name: /Your Trades/i })).toBeVisible();
    await expect(page.getByText(browseNewOfferTitle).first()).toBeVisible();

    // Confirm the newly created offer listing persisted in the catalog API
    const searchRes = await page.request.get(
      `/api/items?q=${encodeURIComponent(browseNewOfferTitle)}`
    );
    expect(searchRes.status()).toBe(200);
    const searchJson = (await searchRes.json()) as { items: Array<{ name: string }> };
    expect(searchJson.items.some((i) => i.name === browseNewOfferTitle)).toBe(true);

    // 3. Inside Listing Detail -> Make Offer (Existing default + New listing inline)
    await page.getByRole('button', { name: 'Discover' }).click();
    await page.getByRole('searchbox').fill('Acoustic Isolation Panels (6-Pack)');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const detailTargetCard = page
      .locator('main article', { hasText: 'Chloe Park' })
      .first();
    await expect(detailTargetCard).toBeVisible();
    await detailTargetCard.locator('h2').click();

    const detailDialog = page.locator('dialog[data-size="full"][open]');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog.getByTestId('offer-source-existing')).toBeChecked();
    await expect(detailDialog.locator('#propose-my-item')).toBeVisible();

    await detailDialog.getByTestId('offer-source-new').locator('..').click();
    await expect(detailDialog.getByTestId('offer-source-new')).toBeChecked();
    await detailDialog.getByTestId('new-offer-name').fill(detailNewOfferTitle);
    await detailDialog
      .getByTestId('new-offer-description')
      .fill('Heavy duty aluminum stand, lightly used.');
    await detailDialog.getByTestId('send-trade-proposal-btn').click();

    await expect(page.getByRole('heading', { name: /Your Trades/i })).toBeVisible();
    await expect(page.getByText(detailNewOfferTitle).first()).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\$\d+|\${2,}/);
    expect(pageErrors).toEqual([]);
  });

  test('defaults to Offer + Make Proposal and exposes For Trade/Offering/Minimal variants in Experiments', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAsDemo(page, 'Alice');

    // Search for Ben Alvarez's trade listing
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const tradeCard = page
      .locator('main article', {
        has: page.getByRole('heading', {
          name: 'Licensed Electrician Wiring Service (4h)',
          exact: true,
        }),
      })
      .first();
    await expect(tradeCard).toBeVisible();

    // 1. Regular UI: Offer + Make Proposal (icon-only with tooltip/aria-label, no Offer Trade/For Trade), switcher hidden
    await expect(page.getByTestId('exp-offer-label-switcher')).toHaveCount(0);
    await expect(tradeCard.getByText('Offer', { exact: true })).toBeVisible();
    await expect(tradeCard.getByText('Offer Trade', { exact: true })).toHaveCount(0);
    await expect(tradeCard.getByText('For Trade', { exact: true })).toHaveCount(0);
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Make Proposal');
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('title', 'Make Proposal');
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveText('');

    // 2. Switch to Experiments UI -> switcher visible
    await page.getByTestId('ui-mode-experiments').click();
    const switcher = page.getByTestId('exp-offer-label-switcher');
    await expect(switcher).toBeVisible();

    // 2a. For Trade + Make Offer variant
    await switcher.getByTestId('exp-offer-label-for_trade').click();
    await expect(tradeCard.getByText('For Trade', { exact: true })).toBeVisible();
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Make Offer');
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('title', 'Make Offer');

    // 2b. Offering + Propose Swap variant (and Looking For + I Have This on Want cards)
    await switcher.getByTestId('exp-offer-label-offering_swap').click();
    await expect(tradeCard.getByText('Offering', { exact: true })).toBeVisible();
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Propose Swap');
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('title', 'Propose Swap');

    await page.getByRole('searchbox').fill('Studio Acoustic Isolation Panels');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const wantCard = page
      .locator('main article', {
        has: page.getByRole('heading', {
          name: 'Studio Acoustic Isolation Panels',
          exact: true,
        }),
      })
      .first();
    await expect(wantCard).toBeVisible();
    await expect(wantCard.getByText('Looking For', { exact: true })).toBeVisible();
    await expect(wantCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'I Have This');
    await expect(wantCard.getByTestId('card-make-offer-button')).toHaveAttribute('title', 'I Have This');

    // 2c. Minimal variant hides Offer badge on standard trade cards while keeping Make Proposal
    await page.getByRole('searchbox').fill('Wiring Service');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(tradeCard).toBeVisible();
    await switcher.getByTestId('exp-offer-label-minimal').click();
    await expect(tradeCard.getByText('Offer', { exact: true })).toHaveCount(0);
    await expect(tradeCard.getByText('For Trade', { exact: true })).toHaveCount(0);
    await expect(tradeCard.getByText('Offering', { exact: true })).toHaveCount(0);
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Make Proposal');

    // 2d. Offer + Make Proposal variant restores badge + Make Proposal
    await switcher.getByTestId('exp-offer-label-offer_proposal').click();
    await expect(tradeCard.getByText('Offer', { exact: true })).toBeVisible();
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Make Proposal');

    // 3. Switch back to Regular UI -> switcher hidden, Offer + Make Proposal active
    await page.getByTestId('ui-mode-regular').click();
    await expect(page.getByTestId('exp-offer-label-switcher')).toHaveCount(0);
    await expect(tradeCard.getByText('Offer', { exact: true })).toBeVisible();
    await expect(tradeCard.getByTestId('card-make-offer-button')).toHaveAttribute('aria-label', 'Make Proposal');

    expect(pageErrors).toEqual([]);
  });
});
