import type { ItemIntent, ItemKind } from '../domain/types';

export const GENERAL_IMAGE_STYLES = [
  'studio_photo',
  'flat_lay',
  'lifestyle',
  'minimal_graphic',
] as const;
export type GeneralImageStyle = (typeof GENERAL_IMAGE_STYLES)[number];

export interface GeneralImageStyleMeta {
  label: string;
  hint: string;
  promptDirection: string;
}

export const GENERAL_IMAGE_STYLE_META: Record<GeneralImageStyle, GeneralImageStyleMeta> = {
  studio_photo: {
    label: 'Clean Studio',
    hint: 'Bright neutral backdrop with soft studio lighting',
    promptDirection:
      'clean commercial studio product photography, bright neutral matte backdrop, soft diffused key lighting, subtle contact shadows, crisp focus',
  },
  flat_lay: {
    label: 'Flat-Lay Kit',
    hint: 'Overhead knolling view showing multiple pieces together',
    promptDirection:
      'top-down overhead flat-lay knolling photography, neatly arranged collection items spaced evenly on a warm light tabletop, balanced natural daylight',
  },
  lifestyle: {
    label: 'Warm Lifestyle',
    hint: 'In-context workspace, studio, or home setting',
    promptDirection:
      'editorial lifestyle photography in a welcoming sunlit workshop or creative studio, natural depth of field, authentic textures, inviting atmosphere',
  },
  minimal_graphic: {
    label: 'Minimal Graphic',
    hint: 'Clean modern editorial illustration with geometric shapes',
    promptDirection:
      'modern minimal editorial illustration, soft matte geometric composition, harmonious color palette, clean vector-inspired shading, calm aesthetic',
  },
};

export interface BuildGeneralImagePromptsInput {
  title?: string | null;
  description?: string | null;
  category?: string | null;
  intent?: ItemIntent;
  itemKind?: ItemKind;
  subListingNames?: string[];
  style: GeneralImageStyle;
  customHint?: string | null;
  count?: number;
}

export interface GeneralListingPromptVariant {
  label: string;
  prompt: string;
  angleNote: string;
}

const ANGLE_VARIANTS: Array<{ label: string; angle: string }> = [
  {
    label: 'Overview shot',
    angle: 'wide three-quarter hero composition showing the full grouped setup clearly',
  },
  {
    label: 'Arranged kit',
    angle: 'organized side-by-side layout emphasizing variety across interchangeable pieces',
  },
  {
    label: 'Detail focus',
    angle: 'closer angled composition highlighting textures, build quality, and practical gear details',
  },
  {
    label: 'Alternate angle',
    angle: 'balanced elevated perspective capturing the full collection with calm negative space',
  },
];

function sanitizePromptText(raw?: string | null, maxLen = 220): string {
  if (!raw) return '';
  return raw
    .replace(/\$+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function buildGeneralListingImagePrompts(
  input: BuildGeneralImagePromptsInput
): GeneralListingPromptVariant[] {
  const safeCount = Math.min(4, Math.max(1, Math.round(input.count ?? 3)));
  const styleMeta = GENERAL_IMAGE_STYLE_META[input.style] ?? GENERAL_IMAGE_STYLE_META.studio_photo;
  const title = sanitizePromptText(input.title, 120) || sanitizePromptText(input.category, 60) || 'Community barter collection';
  const category = sanitizePromptText(input.category, 60) || 'General';
  const description = sanitizePromptText(input.description, 220);
  const customHint = sanitizePromptText(input.customHint, 180);
  const subNames = (input.subListingNames ?? [])
    .map((s) => sanitizePromptText(s, 70))
    .filter(Boolean)
    .slice(0, 4);

  const intentPhrase =
    input.intent === 'want'
      ? 'aspirational mood board representing desired items'
      : input.intent === 'offer_gift'
        ? 'friendly community giveaway assortment'
        : 'curated swappable collection';

  const kindPhrase =
    input.itemKind === 'service'
      ? 'tools, workspace cues, and craft objects representing this service'
      : input.itemKind === 'digital'
        ? 'abstract creative devices and clean desk objects representing digital assets'
        : 'physical gear and equipment';

  const itemsClause =
    subNames.length > 0
      ? `Representative pieces include: ${subNames.join(', ')}.`
      : '';

  const descClause = description ? `Context: ${description}.` : '';
  const hintClause = customHint ? `Visual focus: ${customHint}.` : '';

  const variants: GeneralListingPromptVariant[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const v = ANGLE_VARIANTS[i % ANGLE_VARIANTS.length];
    const prompt = [
      `A ${intentPhrase} for "${title}" in the ${category} category, featuring ${kindPhrase}.`,
      itemsClause,
      descClause,
      hintClause,
      `Composition: ${v.angle}.`,
      `Style: ${styleMeta.promptDirection}.`,
      'No text overlays, no labels, no logos, no watermarks, no price tags, no currency symbols.',
    ]
      .filter(Boolean)
      .join(' ');

    variants.push({
      label: `${styleMeta.label} — ${v.label}`,
      angleNote: v.label,
      prompt,
    });
  }

  return variants;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const end = Math.min(i + CHUNK_SIZE, bytes.length);
    let chunk = '';
    for (let j = i; j < end; j += 1) {
      chunk += String.fromCharCode(bytes[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

export function detectRasterMimeType(
  bytes: Uint8Array
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.byteLength < 12) return null;
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Pure-TypeScript Procedural PNG Encoder (Workers / Node / Browser compatible)
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

const CATEGORY_PALETTES: Array<{ match: RegExp; colors: [RGB, RGB, RGB, RGB] }> = [
  {
    match: /photo|camera|video|studio|light/i,
    colors: [
      [233, 240, 247],
      [196, 214, 232],
      [29, 78, 128],
      [235, 161, 77],
    ],
  },
  {
    match: /music|audio|sound|synth|guitar|mic/i,
    colors: [
      [242, 236, 248],
      [212, 196, 232],
      [88, 54, 138],
      [42, 157, 143],
    ],
  },
  {
    match: /sport|outdoor|bike|camp|hike|cycling/i,
    colors: [
      [232, 245, 238],
      [188, 224, 206],
      [27, 94, 72],
      [231, 111, 81],
    ],
  },
  {
    match: /tool|diy|wood|garden|maker|home|furniture/i,
    colors: [
      [247, 240, 230],
      [228, 209, 182],
      [120, 72, 39],
      [45, 125, 114],
    ],
  },
  {
    match: /tech|electronic|computer|digital|code|laptop/i,
    colors: [
      [232, 242, 248],
      [189, 215, 235],
      [20, 92, 124],
      [62, 180, 137],
    ],
  },
  {
    match: /service|tutor|lesson|design|consult/i,
    colors: [
      [245, 238, 236],
      [229, 204, 196],
      [126, 62, 54],
      [46, 125, 138],
    ],
  },
];

const DEFAULT_PALETTE: [RGB, RGB, RGB, RGB] = [
  [235, 243, 242],
  [199, 222, 219],
  [24, 112, 102],
  [222, 149, 71],
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function pickPalette(category: string, style: GeneralImageStyle): [RGB, RGB, RGB, RGB] {
  const matched = CATEGORY_PALETTES.find((p) => p.match.test(category))?.colors ?? DEFAULT_PALETTE;
  if (style === 'lifestyle') {
    return [
      [clampByte(matched[0][0] + 6), clampByte(matched[0][1] + 2), clampByte(matched[0][2] - 8)],
      [clampByte(matched[1][0] + 10), clampByte(matched[1][1] - 2), clampByte(matched[1][2] - 12)],
      matched[2],
      matched[3],
    ];
  }
  if (style === 'minimal_graphic') {
    return [
      [246, 247, 250],
      matched[1],
      matched[2],
      matched[3],
    ];
  }
  if (style === 'flat_lay') {
    return [
      [242, 240, 234],
      [clampByte(matched[1][0] + 6), clampByte(matched[1][1] + 6), clampByte(matched[1][2] + 4)],
      matched[2],
      matched[3],
    ];
  }
  return matched;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < data.length; i += 1) {
    s1 = (s1 + data[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function createPngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeUint32BE(out, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  writeUint32BE(out, 8 + data.length, crc32(crcInput));
  return out;
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const outLen = 2 + blockCount * 5 + raw.length + 4;
  const out = new Uint8Array(outLen);
  out[0] = 0x78; // CMF: DEFLATE, 32K window
  out[1] = 0x01; // FLG: no dict, check bits valid

  let pos = 2;
  let offset = 0;
  for (let b = 0; b < blockCount; b += 1) {
    const remaining = raw.length - offset;
    const len = Math.min(MAX_BLOCK, remaining);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    out[pos++] = isFinal;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }

  writeUint32BE(out, pos, adler32(raw));
  return out;
}

function blendPixel(
  buf: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  color: RGB,
  alpha: number
): void {
  if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
  const a = alpha > 1 ? 1 : alpha;
  const inv = 1 - a;
  const idx = y * (1 + width * 3) + 1 + x * 3;
  buf[idx] = clampByte(buf[idx] * inv + color[0] * a);
  buf[idx + 1] = clampByte(buf[idx + 1] * inv + color[1] * a);
  buf[idx + 2] = clampByte(buf[idx + 2] * inv + color[2] * a);
}

function drawFilledCircle(
  buf: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r: number,
  color: RGB,
  alpha: number
): void {
  const minX = Math.max(0, Math.floor(cx - r - 1));
  const maxX = Math.min(width - 1, Math.ceil(cx + r + 1));
  const minY = Math.max(0, Math.floor(cy - r - 1));
  const maxY = Math.min(height - 1, Math.ceil(cy + r + 1));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= r + 0.5) {
        const edge = Math.max(0, Math.min(1, r + 0.5 - dist));
        blendPixel(buf, width, height, x, y, color, alpha * edge);
      }
    }
  }
}

function drawRoundedRect(
  buf: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  radius: number,
  color: RGB,
  alpha: number
): void {
  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(width - 1, Math.ceil(x0 + rw));
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(height - 1, Math.ceil(y0 + rh));
  const r = Math.max(0, Math.min(radius, rw / 2, rh / 2));

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x < x0 + r ? x0 + r - x : x > x0 + rw - r ? x - (x0 + rw - r) : 0;
      const dy = y < y0 + r ? y0 + r - y : y > y0 + rh - r ? y - (y0 + rh - r) : 0;
      const dist = Math.hypot(dx, dy);
      if (dist <= r + 0.5) {
        const edge = r === 0 ? 1 : Math.max(0, Math.min(1, r + 0.5 - dist));
        blendPixel(buf, width, height, x, y, color, alpha * edge);
      }
    }
  }
}

export function renderProceduralListingPng(opts: {
  title: string;
  category: string;
  style: GeneralImageStyle;
  variantIndex: number;
  width?: number;
  height?: number;
}): { bytes: Uint8Array; base64: string; mimeType: 'image/png' } {
  const width = opts.width ?? 320;
  const height = opts.height ?? 200;
  const [bgLight, bgMid, primary, accent] = pickPalette(opts.category, opts.style);
  const seed = hashString(`${opts.title}|${opts.category}|${opts.style}|${opts.variantIndex}`);
  const rowStride = 1 + width * 3;
  const raw = new Uint8Array(rowStride * height);

  const angleShift = ((seed % 100) / 100 - 0.5) * 0.35;
  const spotX = width * (0.3 + ((opts.variantIndex * 0.23 + (seed % 17) / 100) % 0.45));
  const spotY = height * (0.28 + ((opts.variantIndex * 0.19) % 0.25));

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter type: None
    const ty = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x += 1) {
      const tx = x / Math.max(1, width - 1);
      const gradT = Math.max(0, Math.min(1, ty * 0.72 + tx * 0.28 + angleShift));
      let r = lerp(bgLight[0], bgMid[0], gradT);
      let g = lerp(bgLight[1], bgMid[1], gradT);
      let b = lerp(bgLight[2], bgMid[2], gradT);

      // Soft studio radial highlight
      const dSpot = Math.hypot((x - spotX) / (width * 0.65), (y - spotY) / (height * 0.75));
      if (dSpot < 1) {
        const glow = (1 - dSpot) * (1 - dSpot) * 0.24;
        r = lerp(r, 255, glow);
        g = lerp(g, 255, glow);
        b = lerp(b, 255, glow);
      }

      const idx = rowStart + 1 + x * 3;
      raw[idx] = clampByte(r);
      raw[idx + 1] = clampByte(g);
      raw[idx + 2] = clampByte(b);
    }
  }

  // Distinct geometric studio / flat-lay / kit composition per variant & style
  const mode = (opts.variantIndex + (opts.style === 'flat_lay' ? 1 : opts.style === 'lifestyle' ? 2 : opts.style === 'minimal_graphic' ? 3 : 0)) % 4;
  const white: RGB = [255, 255, 255];

  if (mode === 0) {
    // Three-card studio ensemble representing a general pool with sub-items
    drawRoundedRect(raw, width, height, 34, 42, 102, 118, 12, primary, 0.14);
    drawRoundedRect(raw, width, height, 30, 34, 102, 118, 12, white, 0.92);
    drawRoundedRect(raw, width, height, 42, 46, 78, 56, 8, primary, 0.85);
    drawFilledCircle(raw, width, height, 81, 74, 18, accent, 0.9);
    drawRoundedRect(raw, width, height, 42, 112, 54, 8, 4, primary, 0.35);
    drawRoundedRect(raw, width, height, 42, 126, 72, 6, 3, primary, 0.18);

    drawRoundedRect(raw, width, height, 148, 36, 138, 60, 12, primary, 0.12);
    drawRoundedRect(raw, width, height, 144, 30, 138, 60, 12, white, 0.92);
    drawFilledCircle(raw, width, height, 174, 60, 18, accent, 0.88);
    drawRoundedRect(raw, width, height, 202, 48, 64, 8, 4, primary, 0.55);
    drawRoundedRect(raw, width, height, 202, 62, 46, 6, 3, primary, 0.25);

    drawRoundedRect(raw, width, height, 148, 108, 138, 54, 12, primary, 0.12);
    drawRoundedRect(raw, width, height, 144, 102, 138, 54, 12, white, 0.92);
    drawRoundedRect(raw, width, height, 158, 114, 30, 30, 8, primary, 0.78);
    drawRoundedRect(raw, width, height, 198, 118, 68, 8, 4, primary, 0.45);
    drawRoundedRect(raw, width, height, 198, 132, 48, 6, 3, accent, 0.65);
  } else if (mode === 1) {
    // Overhead 2x2 knolling flat-lay grid
    const items: Array<[number, number, number, number, RGB, RGB]> = [
      [38, 28, 112, 64, primary, accent],
      [168, 28, 114, 64, accent, primary],
      [38, 108, 72, 64, primary, white],
      [126, 108, 156, 64, primary, accent],
    ];
    for (const [x, y, w, h, c1, c2] of items) {
      drawRoundedRect(raw, width, height, x + 3, y + 4, w, h, 10, primary, 0.12);
      drawRoundedRect(raw, width, height, x, y, w, h, 10, white, 0.92);
      drawFilledCircle(raw, width, height, x + 28, y + h / 2, 15, c1, 0.85);
      drawRoundedRect(raw, width, height, x + 52, y + h / 2 - 8, w - 66, 7, 3, c2, 0.55);
      drawRoundedRect(raw, width, height, x + 52, y + h / 2 + 4, Math.max(12, w - 82), 6, 3, primary, 0.22);
    }
  } else if (mode === 2) {
    // Studio hero pedestals with soft ambient rings
    drawFilledCircle(raw, width, height, width * 0.22, height * 0.34, 62, accent, 0.2);
    drawFilledCircle(raw, width, height, width * 0.8, height * 0.68, 78, primary, 0.18);
    drawRoundedRect(raw, width, height, 42, 128, 236, 40, 14, white, 0.62);
    drawRoundedRect(raw, width, height, 68, 56, 86, 82, 14, primary, 0.88);
    drawFilledCircle(raw, width, height, 111, 97, 22, white, 0.88);
    drawFilledCircle(raw, width, height, 111, 97, 11, accent, 0.92);
    drawRoundedRect(raw, width, height, 168, 76, 82, 62, 12, accent, 0.85);
    drawRoundedRect(raw, width, height, 182, 92, 54, 12, 6, white, 0.82);
    drawRoundedRect(raw, width, height, 182, 112, 34, 10, 5, primary, 0.55);
  } else {
    // Minimal overlapping editorial circles & tilted stack
    drawFilledCircle(raw, width, height, width * 0.35, height * 0.52, 66, primary, 0.82);
    drawFilledCircle(raw, width, height, width * 0.6, height * 0.44, 54, accent, 0.82);
    drawFilledCircle(raw, width, height, width * 0.66, height * 0.66, 36, white, 0.86);
    drawRoundedRect(raw, width, height, 76, 74, 168, 52, 26, white, 0.9);
    drawFilledCircle(raw, width, height, 108, 100, 15, primary, 0.88);
    drawRoundedRect(raw, width, height, 134, 90, 86, 8, 4, primary, 0.55);
    drawRoundedRect(raw, width, height, 134, 105, 58, 7, 3, accent, 0.72);
  }

  // Assemble PNG chunks
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const ihdrChunk = createPngChunk('IHDR', ihdr);
  const idatChunk = createPngChunk('IDAT', zlibStore(raw));
  const iendChunk = createPngChunk('IEND', new Uint8Array(0));

  const totalLen = signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
  const png = new Uint8Array(totalLen);
  let pos = 0;
  png.set(signature, pos);
  pos += signature.length;
  png.set(ihdrChunk, pos);
  pos += ihdrChunk.length;
  png.set(idatChunk, pos);
  pos += idatChunk.length;
  png.set(iendChunk, pos);

  return {
    bytes: png,
    base64: bytesToBase64(png),
    mimeType: 'image/png',
  };
}
