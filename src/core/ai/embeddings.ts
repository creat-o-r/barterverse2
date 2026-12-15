/**
 * Deterministic 384-dimensional offline text embeddings and similarity helpers.
 * Uses semantic synonym clusters combined with token, bigram, and character-trigram
 * hashing so synonymous barter concepts align cleanly without network access.
 */

export const EMBEDDING_DIM = 384;

/**
 * Curated semantic synonym clusters for barter domains.
 * Each cluster activates shared deterministic slots in the 384-dim space so
 * synonymous terms (e.g. couch/sofa, guitar/stratocaster, espresso/coffee)
 * produce high cosine similarity offline.
 */
const SYNONYM_CLUSTERS: ReadonlyArray<{ id: string; weight: number; patterns: RegExp[] }> = [
  {
    id: 'seating_sofa',
    weight: 3.2,
    patterns: [/\bcouch(es)?\b/i, /\bsofa(s)?\b/i, /\bloveseat\b/i, /\bsectional\b/i, /\bsettee\b/i, /\bfuton\b/i],
  },
  {
    id: 'guitar_music',
    weight: 3.2,
    patterns: [
      /\bguitar(s)?\b/i,
      /\bstratocaster\b/i,
      /\btelecaster\b/i,
      /\bfender\b/i,
      /\bgibson\b/i,
      /\bacoustic guitar\b/i,
      /\belectric guitar\b/i,
      /\bguitar amp\b/i,
    ],
  },
  {
    id: 'espresso_coffee',
    weight: 3.2,
    patterns: [
      /\bespresso\b/i,
      /\bcoffee\b/i,
      /\bbarista\b/i,
      /\bcappuccino\b/i,
      /\blatte\b/i,
      /\bbreville\b/i,
      /\bgaggia\b/i,
      /\bportafilter\b/i,
    ],
  },
  {
    id: 'camera_mirrorless',
    weight: 3.0,
    patterns: [
      /\bsony\s*e[-\s]?mount\b/i,
      /\be[-\s]?mount\b/i,
      /\bmirrorless\b/i,
      /\bcamera\b/i,
      /\balpha\s*a7\b/i,
      /\ba7\s*(iii|iv|c|r)?\b/i,
      /\blens\b/i,
      /\bprime\s*lens\b/i,
      /\bdslr\b/i,
      /\bfull[-\s]?frame\b/i,
    ],
  },
  {
    id: 'electrical_wiring',
    weight: 3.2,
    patterns: [
      /\belectrician\b/i,
      /\bwiring\b/i,
      /\belectrical\b/i,
      /\bcircuit\b/i,
      /\bbreaker\b/i,
      /\bpanel\s*upgrade\b/i,
      /\boutlet(s)?\b/i,
      /\brewire\b/i,
    ],
  },
  {
    id: 'tablet_ipad',
    weight: 3.2,
    patterns: [
      /\bipad\b/i,
      /\btablet\b/i,
      /\bapple\s*pencil\b/i,
      /\bprocreate\b/i,
      /\bstylus\b/i,
      /\bdrawing\s*pad\b/i,
    ],
  },
  {
    id: 'acoustic_studio',
    weight: 3.0,
    patterns: [
      /\bacoustic\s*(foam|panel|panels)\b/i,
      /\bsoundproof(ing)?\b/i,
      /\bsound\s*treatment\b/i,
      /\bstudio\s*(foam|panels|monitor)\b/i,
      /\bbass\s*trap\b/i,
    ],
  },
  {
    id: 'bicycle_cycling',
    weight: 3.0,
    patterns: [/\bbike\b/i, /\bbicycle\b/i, /\bcycling\b/i, /\bcommuter\s*bike\b/i, /\broad\s*bike\b/i, /\bmountain\s*bike\b/i],
  },
  {
    id: 'monitor_display',
    weight: 3.0,
    patterns: [/\bmonitor\b/i, /\bdisplay\b/i, /\bultrawide\b/i, /\b4k\s*screen\b/i, /\bcomputer\s*screen\b/i],
  },
  {
    id: 'laptop_computing',
    weight: 3.0,
    patterns: [/\blaptop\b/i, /\bmacbook\b/i, /\bnotebook\b/i, /\bthinkpad\b/i, /\bultrabook\b/i],
  },
  {
    id: 'power_tools',
    weight: 3.0,
    patterns: [/\bdrill\b/i, /\bimpact\s*driver\b/i, /\bmakita\b/i, /\bdewalt\b/i, /\bmilwaukee\b/i, /\bpower\s*tool(s)?\b/i],
  },
  {
    id: 'desk_workspace',
    weight: 3.0,
    patterns: [/\bstanding\s*desk\b/i, /\bworkstation\b/i, /\boffice\s*desk\b/i, /\bergonomic\s*chair\b/i, /\bherman\s*miller\b/i],
  },
  {
    id: 'vinyl_turntable',
    weight: 3.0,
    patterns: [/\bvinyl\b/i, /\bturntable\b/i, /\brecord\s*player\b/i, /\bhi[-\s]?fi\b/i, /\bphono\b/i],
  },
  {
    id: 'camping_outdoor',
    weight: 3.0,
    patterns: [/\btent\b/i, /\bcamping\b/i, /\bsleeping\s*bag\b/i, /\bbackpack(ing)?\b/i, /\bhiking\b/i],
  },
  {
    id: 'digital_design_audio',
    weight: 2.8,
    patterns: [/\bfigma\b/i, /\bui\s*kit\b/i, /\bdesign\s*system\b/i, /\bableton\b/i, /\bsample\s*pack\b/i, /\bdaw\b/i, /\bsynth\b/i],
  },
  {
    id: 'woodworking_tutoring',
    weight: 2.8,
    patterns: [/\bcarpentry\b/i, /\bwoodworking\b/i, /\bcabinet\b/i, /\bhandyman\b/i, /\btutoring\b/i, /\bcoaching\b/i, /\blesson(s)?\b/i],
  },
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'from',
  'into',
  'your',
  'have',
  'has',
  'are',
  'was',
  'were',
  'will',
  'can',
  'any',
  'looking',
  'offering',
  'trade',
  'swap',
  'barter',
  'item',
  'condition',
  'very',
  'good',
  'nice',
  'great',
  'used',
]);

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function addHashedFeature(vec: Float64Array, feature: string, weight: number, projections = 2): void {
  for (let p = 0; p < projections; p++) {
    const h1 = fnv1a32(`${p}:${feature}`, 0x811c9dc5 + p * 0x9e3779b9);
    const h2 = fnv1a32(`sign:${p}:${feature}`, 0x27d4eb2d + p * 0x165667b1);
    const idx = h1 % EMBEDDING_DIM;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  }
}

export function normalizeL2(vec: number[] | Float64Array): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  if (sumSq <= 1e-12) {
    const out = new Array<number>(EMBEDDING_DIM).fill(0);
    out[0] = 1;
    return out;
  }
  const invNorm = 1 / Math.sqrt(sumSq);
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Number((vec[i] * invNorm).toFixed(6));
  }
  return out;
}

export function embedTextDeterministic(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const raw = (text ?? '').trim();
  if (!raw) {
    return normalizeL2(vec);
  }

  const normalized = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Semantic synonym clusters (projected across 4 deterministic bins for strong cluster alignment)
  for (const cluster of SYNONYM_CLUSTERS) {
    let hits = 0;
    for (const pattern of cluster.patterns) {
      if (pattern.test(normalized)) {
        hits++;
      }
    }
    if (hits > 0) {
      const clusterWeight = cluster.weight * Math.min(1.6, 1 + (hits - 1) * 0.25);
      addHashedFeature(vec, `cluster:${cluster.id}`, clusterWeight, 4);
    }
  }

  // 2. Token unigrams & word bigrams
  const tokens = normalized
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addHashedFeature(vec, `tok:${tok}`, 1.25, 2);
    if (i + 1 < tokens.length) {
      addHashedFeature(vec, `bi:${tok}_${tokens[i + 1]}`, 0.9, 2);
    }
  }

  // 3. Character trigrams for morphological & fuzzy typo alignment
  const compact = ` ${tokens.join(' ')} `;
  if (compact.length >= 3) {
    for (let i = 0; i <= compact.length - 3; i++) {
      const tri = compact.slice(i, i + 3);
      if (!tri.includes('  ')) {
        addHashedFeature(vec, `tri:${tri}`, 0.35, 1);
      }
    }
  }

  return normalizeL2(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-12) {
    return 0;
  }
  const cos = dot / denom;
  return Math.max(-1, Math.min(1, cos));
}

export function buildItemEmbeddingText(item: {
  name: string;
  category: string;
  description: string;
  specifications?: Record<string, string>;
  condition?: string;
  desiredSummary?: string | null;
}): string {
  const parts: string[] = [item.name.trim(), item.category.trim(), item.description.trim()];
  if (item.condition && item.condition !== 'not_applicable') {
    parts.push(`condition ${item.condition.replace(/_/g, ' ')}`);
  }
  if (item.specifications) {
    const specEntries = Object.entries(item.specifications)
      .filter(([, v]) => Boolean(v && String(v).trim()))
      .map(([k, v]) => `${k} ${v}`);
    if (specEntries.length > 0) {
      parts.push(specEntries.join(' '));
    }
  }
  if (item.desiredSummary && item.desiredSummary.trim()) {
    parts.push(`desired ${item.desiredSummary.trim()}`);
  }
  return parts.filter(Boolean).join(' | ');
}
