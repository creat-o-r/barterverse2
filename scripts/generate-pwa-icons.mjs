import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const OUT_DIR = path.resolve(process.cwd(), 'public/icons');

function roundCoord(value) {
  return Number(value.toFixed(2));
}

function buildCycleArrowsMarkup({ radius, strokeWidth, arcDeg, headLen }) {
  const cx = 256;
  const cy = 256;
  const startDeg = -90 - arcDeg / 2;
  const endDeg = -90 + arcDeg / 2;
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;

  const x1 = roundCoord(cx + radius * Math.cos(startRad));
  const y1 = roundCoord(cy + radius * Math.sin(startRad));
  const x2 = roundCoord(cx + radius * Math.cos(endRad));
  const y2 = roundCoord(cy + radius * Math.sin(endRad));

  const backRad = ((endDeg - 95) * Math.PI) / 180;
  const wingSpread = (42 * Math.PI) / 180;
  const ox = roundCoord(x2 + headLen * Math.cos(backRad + wingSpread));
  const oy = roundCoord(y2 + headLen * Math.sin(backRad + wingSpread));
  const ix = roundCoord(x2 + headLen * Math.cos(backRad - wingSpread));
  const iy = roundCoord(y2 + headLen * Math.sin(backRad - wingSpread));

  const singleArrow = [
    `<path d="M ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2}" />`,
    `<path d="M ${ox} ${oy} L ${x2} ${y2} L ${ix} ${iy}" />`,
  ].join('\n      ');

  return [0, 120, 240]
    .map(
      (deg) => `    <g transform="rotate(${deg} ${cx} ${cy})">
      ${singleArrow}
    </g>`
    )
    .join('\n');
}

function buildIconSvg({ size, maskable = false, badge = false, includeTransform = true }) {
  const pad = maskable ? Math.round(size * 0.2) : 0;
  const inner = size - pad * 2;
  const scale = inner / 512;

  if (badge) {
    // Monochrome white silhouette on transparent background for Android status-bar badge
    const badgeArrows = buildCycleArrowsMarkup({
      radius: 152,
      strokeWidth: 44,
      arcDeg: 72,
      headLen: 54,
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <g fill="none" stroke="#ffffff" stroke-width="44" stroke-linecap="round" stroke-linejoin="round">
${badgeArrows}
  </g>
</svg>`;
  }

  const rx = maskable ? 0 : size === 512 ? 112 : Math.round(size * 0.22);
  const arrows = buildCycleArrowsMarkup({
    radius: 136,
    strokeWidth: 32,
    arcDeg: 76,
    headLen: 44,
  });
  const groupTransform =
    includeTransform && (pad !== 0 || scale !== 1)
      ? ` transform="translate(${pad}, ${pad}) scale(${scale})"`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bv-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#14b8a6" />
      <stop offset="55%" stop-color="#0d9488" />
      <stop offset="100%" stop-color="#0f766e" />
    </linearGradient>
    <linearGradient id="bv-glow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${rx}" fill="url(#bv-bg)" />
  <rect width="${size}" height="${Math.round(size * 0.5)}" rx="${rx}" fill="url(#bv-glow)" />
  <g${groupTransform} fill="none" stroke="#ffffff" stroke-width="32" stroke-linecap="round" stroke-linejoin="round">
${arrows}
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

  const masterSvg = buildIconSvg({
    size: 512,
    maskable: false,
    badge: false,
    includeTransform: false,
  });
  await writeFile(path.join(OUT_DIR, 'icon.svg'), `${masterSvg}\n`, 'utf8');
  console.log('[pwa-icons] wrote icon.svg (512x512)');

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
