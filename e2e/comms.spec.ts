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

test.describe('Embedded Social Communications E2E (Experiments Mode)', () => {
  test('stays hidden in Regular mode and enables Q&A, contextual DM, Meetup card, Pool Lounge, and Inbox in Experiments mode', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await signInAsDemo(page, 'Alice');

    // 1. Regular mode: embedded comms surfaces are hidden
    await expect(page.getByTestId('nav-comms-button')).toBeHidden();
    const benCardRegular = page.locator('article', { hasText: 'Ben Alvarez' }).first();
    await expect(benCardRegular).toBeVisible();
    await benCardRegular.getByRole('button', { name: 'Details' }).click();
    await expect(page.getByTestId('item-qa-section')).toBeHidden();
    await expect(page.getByTestId('item-detail-message-trader')).toBeHidden();
    await page.getByRole('button', { name: /Close/i }).first().click();

    // 2. Switch to Experiments mode via footer toggle
    const experimentsBtn = page.getByTestId('ui-mode-experiments');
    await experimentsBtn.click();
    await expect(experimentsBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('nav-comms-button')).toBeVisible();

    // 3. Open Ben's listing in Experiments mode and post in Public Q&A
    const benCardExp = page.locator('article', { hasText: 'Ben Alvarez' }).first();
    await expect(benCardExp).toBeVisible();
    await benCardExp.locator('h2').click();

    const qaSection = page.getByTestId('item-qa-section');
    await expect(qaSection).toBeVisible();

    const qaText = `E2E Q&A question ${Date.now()}`;
    await qaSection.getByPlaceholder(/Ask a public question/i).fill(qaText);
    await qaSection.getByRole('button', { name: 'Send' }).click();
    await expect(qaSection.getByText(qaText)).toBeVisible();

    // 4. Click Message Trader to open CommsDrawer in DM mode
    await page.getByTestId('item-detail-message-trader').click();

    const drawer = page.getByTestId('comms-drawer');
    await expect(drawer).toBeVisible();

    const dmText = `Hi! Can we swap this weekend? (${Date.now()})`;
    await drawer.getByPlaceholder(/Write a message/i).fill(dmText);
    await drawer.getByRole('button', { name: 'Send' }).click();
    await expect(drawer.getByText(dmText)).toBeVisible();

    // Send an interactive Meetup Proposal card in the DM
    await drawer.getByRole('button', { name: 'Meetup' }).click();
    await drawer.getByPlaceholder(/Location/i).fill('Ferry Building Coffee');
    await drawer.getByRole('button', { name: 'Send Meetup Card' }).click();
    await expect(drawer.getByTestId('comms-card-meetup').first()).toBeVisible();

    // Close drawer
    await drawer.getByRole('button', { name: 'Close messages drawer' }).click();
    await expect(drawer).toBeHidden();

    // 5. Open Projects & Community Pools -> post Missing-Hop Callout in Pool Lounge
    await page.getByTestId('account-menu-button').click();
    await page.getByRole('button', { name: 'My Projects' }).click();

    const lounge = page.getByTestId('project-pool-lounge');
    await expect(lounge).toBeVisible();
    await lounge.getByRole('button', { name: 'Missing Hop' }).click();
    await lounge.getByPlaceholder(/What you're offering/i).fill('Vintage Delay Pedal');
    await lounge.getByPlaceholder(/Missing item\/skill needed/i).fill('Portable Audio Interface');
    await lounge.getByRole('button', { name: 'Post Callout' }).click();
    await expect(lounge.getByTestId('comms-card-missing-hop').first()).toBeVisible();

    // 6. Open unified inbox from top nav and verify threads exist
    await page.getByTestId('nav-comms-button').click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('inbox-room-dm').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
