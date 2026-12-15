import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VALUE_TIERS,
  formatValueTierCompact,
  formatValueTierOption,
  getTierParityInfo,
  getValueTierAnchor,
  getValueTierExamples,
  getValueTierInfo,
} from '../src/core/domain/types';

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

describe('Swap Tiers and itemKind-aware anchors', () => {
  it('defines all 5 sequential pure-barter levels without currency or T1-T5 codes', () => {
    expect(VALUE_TIERS).toHaveLength(5);
    expect(VALUE_TIERS.map((t) => t.tier)).toEqual([1, 2, 3, 4, 5]);
    expect(VALUE_TIERS.map((t) => t.label)).toEqual([
      'Small',
      'Everyday',
      'Substantial',
      'Major',
      'Flagship',
    ]);
    for (const tier of VALUE_TIERS) {
      expect(tier.label.length).toBeGreaterThan(0);
      expect(tier.generalAnchor.length).toBeGreaterThan(0);
      expect(tier.generalAnchor).not.toMatch(/\$|\bT[1-5]\b/);
      for (const kind of ['physical', 'service', 'digital'] as const) {
        expect(tier.anchorByKind[kind].length).toBeGreaterThan(0);
        expect(tier.examplesByKind[kind].length).toBeGreaterThan(0);
        expect(tier.anchorByKind[kind]).not.toMatch(/\$|\bT[1-5]\b/);
        expect(tier.examplesByKind[kind]).not.toMatch(/\$|\bT[1-5]\b/);
      }
    }
  });

  it('never shows service hour or favor anchors on physical items', () => {
    const hourOrFavor = /\b\d+h\b|half-day|full-day|multi-day|favor/i;
    for (const tier of VALUE_TIERS) {
      expect(tier.anchorByKind.physical).not.toMatch(hourOrFavor);
      expect(tier.examplesByKind.physical).not.toMatch(hourOrFavor);
      expect(getValueTierAnchor(tier.tier, 'physical')).not.toMatch(hourOrFavor);
      expect(getValueTierExamples(tier.tier, 'physical')).not.toMatch(hourOrFavor);
      expect(formatValueTierOption(tier.tier, 'physical')).not.toMatch(hourOrFavor);
    }
    expect(getValueTierAnchor(2, 'service')).toBe('1–2h help');
    expect(getValueTierAnchor(3, 'service')).toBe('Half-day skill');
    expect(getValueTierAnchor(3, 'digital')).toBe('Full kit / audit');
  });

  it('clamps out-of-range or non-finite inputs safely', () => {
    expect(getValueTierInfo(0).tier).toBe(1);
    expect(getValueTierInfo(-3).tier).toBe(1);
    expect(getValueTierInfo(9).tier).toBe(5);
    expect(getValueTierInfo(3.6).tier).toBe(4);
    expect(getValueTierInfo(Number.NaN).tier).toBe(3);
  });

  it('formats option and compact labels cleanly for neutral and itemKind-specific contexts', () => {
    expect(formatValueTierOption(1)).toBe('Tier 1 · Small');
    expect(formatValueTierOption(4, 'physical')).toBe('Tier 4 · Major (High-end gear)');
    expect(formatValueTierCompact(3, 'service')).toBe('Tier 3 · Substantial (Half-day skill)');
    expect(formatValueTierCompact(5, 'digital')).toBe('Tier 5 · Flagship (Full system)');
    for (const n of [1, 2, 3, 4, 5]) {
      expect(formatValueTierOption(n)).not.toMatch(/\$|\bT[1-5]\b/);
      expect(formatValueTierCompact(n)).not.toMatch(/\$|\bT[1-5]\b/);
    }
  });

  it('computes parity status for gift, even, close, gap, and lopsided swaps without $ or T-codes', () => {
    const cases = [
      getTierParityInfo(1, 5, true),
      getTierParityInfo(3, 3),
      getTierParityInfo(3, 4),
      getTierParityInfo(2, 4),
      getTierParityInfo(1, 4),
      getTierParityInfo(1, 5),
    ];
    expect(cases.map((c) => c.status)).toEqual([
      'gift',
      'even',
      'close',
      'gap',
      'lopsided',
      'lopsided',
    ]);
    for (const c of cases) {
      expect(c.shortLabel).not.toMatch(/\$|\bT[1-5]\b/);
      expect(c.detail).not.toMatch(/\$|\bT[1-5]\b/);
    }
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
