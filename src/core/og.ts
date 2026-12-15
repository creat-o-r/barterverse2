export interface OgItemMetadata {
  id: string;
  name: string;
  description: string;
  intent?: string | null;
  category?: string | null;
  displayArea?: string | null;
  imageUrls?: string[] | null;
}

/**
 * Strictly escapes HTML special characters (`&`, `<`, `>`, `"`, `'`) to prevent XSS
 * when injecting user-authored listing metadata into server-rendered HTML templates.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSafeImageUrl(rawUrl: string | undefined, normalizedBaseUrl: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/')) {
    return `${normalizedBaseUrl}${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatIntentLabel(intent?: string | null): string {
  switch (intent) {
    case 'offer_gift':
      return 'Gift';
    case 'want':
      return 'Wanted';
    case 'offer_trade':
    default:
      return 'For Trade';
  }
}

/**
 * Runtime-agnostic OpenGraph / Twitter Card HTML injector.
 * Replaces `<!--OG_TAGS-->` in `htmlTemplate` with escaped `<title>` and social meta tags.
 */
export function injectItemOgTags(
  htmlTemplate: string,
  item: OgItemMetadata,
  baseUrl: string
): string {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const intentLabel = formatIntentLabel(item.intent);
  const titleParts = [`${item.name} (${intentLabel})`];
  if (item.displayArea) titleParts.push(item.displayArea);
  titleParts.push('BarterVerse');

  const title = escapeHtml(titleParts.join(' · '));
  const rawDesc = (item.description || '').replace(/\s+/g, ' ').trim();
  const truncatedDesc = rawDesc.length > 200 ? `${rawDesc.slice(0, 197)}...` : rawDesc;
  const description = escapeHtml(
    truncatedDesc || `${intentLabel} in ${item.category ?? 'General'} on BarterVerse`
  );
  const canonicalUrl = escapeHtml(`${normalizedBaseUrl}/items/${encodeURIComponent(item.id)}`);

  const safeImage = resolveSafeImageUrl(item.imageUrls?.[0], normalizedBaseUrl);
  const twitterCard = safeImage ? 'summary_large_image' : 'summary';

  const tags: string[] = [
    `<title>${title}</title>`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${canonicalUrl}" />`,
    `<meta name="twitter:card" content="${escapeHtml(twitterCard)}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
  ];

  if (safeImage) {
    const escapedImage = escapeHtml(safeImage);
    tags.push(`<meta property="og:image" content="${escapedImage}" />`);
    tags.push(`<meta name="twitter:image" content="${escapedImage}" />`);
  }

  const ogBlock = tags.join('\n    ');
  if (htmlTemplate.includes('<!--OG_TAGS-->')) {
    return htmlTemplate.replace('<!--OG_TAGS-->', ogBlock);
  }
  if (htmlTemplate.includes('</head>')) {
    return htmlTemplate.replace('</head>', `    ${ogBlock}\n  </head>`);
  }
  return `${ogBlock}\n${htmlTemplate}`;
}
