import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const OUT_DIR = path.resolve(process.cwd(), 'public/icons');

function buildIconSvg({ size, maskable = false, badge = false }) {
  const pad = maskable ? Math.round(size * 0.2) : 0;
  const inner = size - pad * 2;
  const scale = inner / 512;

  if (badge) {
    // Monochrome white silhouette on transparent background for Android status-bar badge
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <g fill="none" stroke="#ffffff" stroke-width="48" stroke-linecap="round" stroke-linejoin="round">
    <path d="M96 188 H402" />
    <path d="M320 112 L406 188 L320 264" />
    <path d="M416 324 H110" />
    <path d="M192 248 L106 324 L192 400" />
  </g>
</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bv-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#14b8a6" />
      <stop offset="55%" stop-color="#0d9488" />
      <stop offset="100%" stop-color="#0f766e" />
    </linearGradient>
    <linearGradient id="bv-glow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.2" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${maskable ? 0 : Math.round(size * 0.22)}" fill="url(#bv-bg)" />
  <rect width="${size}" height="${Math.round(size * 0.5)}" rx="${maskable ? 0 : Math.round(size * 0.22)}" fill="url(#bv-glow)" />
  <g transform="translate(${pad}, ${pad}) scale(${scale})" fill="none" stroke="#ffffff" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">
    <path d="M126 198 H372" />
    <path d="M306 132 L378 198 L306 264" />
    <path d="M386 314 H140" />
    <path d="M206 248 L134 314 L206 380" />
  </g>
</svg>`;
}

const TARGETS = [
  { file: 'icon-192.png', size: 192, maskable: false, badge: false, omitBackground: true },
  { file: 'icon-512.png', size: 512, maskable: false, badge: false, omitBackground: true },
  { file: 'icon-maskable-192.png', size: 192, maskable: true, badge: false, omitBackground: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true, badge: false, omitBackground: false },
  { file: 'apple-touch-icon.png', size: 180, maskable: true, badge: false, omitBackground: false },
  { file: 'badge-96.png', size: 96, maskable: false, badge: true, omitBackground: true },
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();

    for (const target of TARGETS) {
      await page.setViewportSize({ width: target.size, height: target.size });
      const svg = buildIconSvg(target);
      await page.setContent(
        `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;">${svg}</body></html>`
      );
      const pngBuffer = await page.screenshot({
        type: 'png',
        omitBackground: target.omitBackground,
      });
      await writeFile(path.join(OUT_DIR, target.file), pngBuffer);
      console.log(`[pwa-icons] wrote ${target.file} (${target.size}x${target.size})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[pwa-icons] failed:', err);
  process.exit(1);
});
