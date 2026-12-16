import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateAndNormalizeItemInput } from '../src/core/domain/guards';
import { inferEstimatedValueTier } from '../src/core/domain/types';

function collectClientSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectClientSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Silent backend tier inference & no-currency guard', () => {
  it('infers internal fairness bands across gifts, small items, everyday items, major gear, and flagships', () => {
    expect(
      inferEstimatedValueTier({
        name: 'Spare HDMI Cable',
        intent: 'offer_gift',
      })
    ).toBe(1);

    expect(
      inferEstimatedValueTier({
        name: 'USB-C Braided Cable',
        category: 'Electronics',
        itemKind: 'physical',
        condition: 'good',
      })
    ).toBe(1);

    expect(
      inferEstimatedValueTier({
        name: 'Cork Yoga Mat',
        category: 'Sports',
        itemKind: 'physical',
        condition: 'good',
      })
    ).toBe(2);

    expect(
      inferEstimatedValueTier({
        name: 'Wooden Bookshelf',
        category: 'Furniture',
        itemKind: 'physical',
        condition: 'good',
      })
    ).toBe(3);

    expect(
      inferEstimatedValueTier({
        name: 'Fujifilm X-T4 Mirrorless Camera',
        category: 'Photography',
        itemKind: 'physical',
        condition: 'like_new',
      })
    ).toBe(4);

    expect(
      inferEstimatedValueTier({
        name: 'MacBook Pro Workstation',
        category: 'Electronics',
        itemKind: 'physical',
        condition: 'like_new',
      })
    ).toBe(5);
  });

  it('steps down inferred tier for fair or for_parts physical items', () => {
    expect(
      inferEstimatedValueTier({
        name: 'iPad Pro Tablet',
        itemKind: 'physical',
        condition: 'fair',
      })
    ).toBe(3);

    expect(
      inferEstimatedValueTier({
        name: 'iPad Pro Tablet',
        itemKind: 'physical',
        condition: 'for_parts',
      })
    ).toBe(3);
  });

  it('preserves explicit estimatedValueTier and auto-infers when omitted in validateAndNormalizeItemInput', () => {
    const explicit = validateAndNormalizeItemInput({
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Electronics',
      name: 'Custom Studio Rig',
      description: 'Complete studio audio rack.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 5,
      deliveryMethods: ['public_meetup'],
      desiredCategories: [],
      returnWants: [],
    });
    expect(explicit.normalized.estimatedValueTier).toBe(5);

    const inferred = validateAndNormalizeItemInput({
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Photography',
      name: 'Sony A7 Mirrorless Camera',
      description: 'Clean full-frame body.',
      imageUrls: [],
      specifications: {},
      deliveryMethods: ['public_meetup'],
      desiredCategories: [],
      returnWants: [],
    });
    expect(inferred.normalized.estimatedValueTier).toBe(4);
  });

  it('enforces no currency ($) symbols in any client source file', () => {
    const clientRoot = join(process.cwd(), 'src', 'client');
    const files = collectClientSourceFiles(clientRoot);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content, `Currency $ found in ${file}`).not.toMatch(/\$\d+|\${2,}/);
    }
  });
});
