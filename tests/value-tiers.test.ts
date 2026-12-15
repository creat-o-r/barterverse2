import { describe, expect, it } from 'vitest';
import {
  VALUE_TIERS,
  formatValueTierCompact,
  formatValueTierOption,
  getTierParityInfo,
  getValueTierInfo,
} from '../src/core/domain/types';

describe('Value Tier scale and parity helpers', () => {
  it('defines all 5 sequential tiers with labels, price ranges, and examples', () => {
    expect(VALUE_TIERS).toHaveLength(5);
    expect(VALUE_TIERS.map((t) => t.tier)).toEqual([1, 2, 3, 4, 5]);
    for (const tier of VALUE_TIERS) {
      expect(tier.label.length).toBeGreaterThan(0);
      expect(tier.shortLabel).toBe(`T${tier.tier}`);
      expect(tier.priceRange.length).toBeGreaterThan(0);
      expect(tier.examples.length).toBeGreaterThan(0);
    }
  });

  it('clamps out-of-range or non-finite inputs safely', () => {
    expect(getValueTierInfo(0).tier).toBe(1);
    expect(getValueTierInfo(-3).tier).toBe(1);
    expect(getValueTierInfo(9).tier).toBe(5);
    expect(getValueTierInfo(3.6).tier).toBe(4);
    expect(getValueTierInfo(Number.NaN).tier).toBe(3);
  });

  it('formats option and compact tier labels clearly', () => {
    expect(formatValueTierOption(1)).toBe('Tier 1 · Starter (Under $25)');
    expect(formatValueTierOption(4)).toBe('Tier 4 · Premium ($400–$1,200)');
    expect(formatValueTierCompact(3)).toBe('T3 · Mid-Range ($100–$400)');
    expect(formatValueTierCompact(5)).toBe('T5 · Flagship ($1,200+)');
  });

  it('computes parity status for gift, even, close, gap, and lopsided swaps', () => {
    expect(getTierParityInfo(1, 5, true).status).toBe('gift');
    expect(getTierParityInfo(3, 3).status).toBe('even');
    expect(getTierParityInfo(3, 4).status).toBe('close');
    expect(getTierParityInfo(2, 4).status).toBe('gap');
    expect(getTierParityInfo(1, 4).status).toBe('lopsided');
    expect(getTierParityInfo(1, 5).status).toBe('lopsided');
  });
});
