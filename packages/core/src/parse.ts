import type { OgTags } from './types.js';

/**
 * Extracts Open Graph and Twitter card metadata from an HTML document.
 *
 * Regex rather than a DOM parser, deliberately: it keeps the package
 * dependency-free and runnable in any runtime, and the job is narrow enough
 * that a parser buys little. We only ever pull strings out — nothing here
 * evaluates, resolves or fetches anything the document says.
 *
 * Consumers render these values. They come from an arbitrary third-party page,
 * so treat them as untrusted text: escape on output, never inject as HTML.
 */

/** Matches a meta tag by `property=` or `name=`, in either attribute order. */
function metaContent(html: string, key: string): string | null {
  const k = escapeRegExp(key);
  // property/name first, then content
  const forward = new RegExp(
    `<meta[^>]+(?:property|name)\\s*=\\s*["']${k}["'][^>]*?content\\s*=\\s*["']([^"']*)["']`,
    'i',
  );
  // content first, then property/name — both orders occur in the wild
  const reverse = new RegExp(
    `<meta[^>]+content\\s*=\\s*["']([^"']*)["'][^>]*?(?:property|name)\\s*=\\s*["']${k}["']`,
    'i',
  );

  const match = html.match(forward) ?? html.match(reverse);
  return match?.[1] !== undefined ? decodeEntities(match[1].trim()) : null;
}

function linkHref(html: string, rel: string): string | null {
  const r = escapeRegExp(rel);
  const forward = new RegExp(
    `<link[^>]+rel\\s*=\\s*["']${r}["'][^>]*?href\\s*=\\s*["']([^"']*)["']`,
    'i',
  );
  const reverse = new RegExp(
    `<link[^>]+href\\s*=\\s*["']([^"']*)["'][^>]*?rel\\s*=\\s*["']${r}["']`,
    'i',
  );

  const match = html.match(forward) ?? html.match(reverse);
  return match?.[1] !== undefined ? decodeEntities(match[1].trim()) : null;
}

function documentTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (match?.[1] === undefined) return null;
  const text = decodeEntities(match[1].replace(/\s+/g, ' ').trim());
  return text.length > 0 ? text : null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Decodes the five entities XML/HTML requires. Numeric and named entities
 * beyond these are left alone — they render fine as text, and expanding the
 * full HTML entity table is not worth a dependency here.
 *
 * `&amp;` is resolved last so `&amp;lt;` yields the literal `&lt;` rather than
 * being double-decoded into `<`.
 */
function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function parseOgTags(html: string): OgTags {
  const ogTitle = metaContent(html, 'og:title');
  const htmlTitle = documentTitle(html);
  const ogDescription = metaContent(html, 'og:description');
  const metaDescription = metaContent(html, 'description');

  return {
    // The fallbacks mirror what the platforms themselves do, so the reported
    // title is the one that would actually appear on the card.
    title: ogTitle ?? htmlTitle,
    description: ogDescription ?? metaDescription,
    image: metaContent(html, 'og:image'),
    imageAlt: metaContent(html, 'og:image:alt'),
    siteName: metaContent(html, 'og:site_name'),
    url: metaContent(html, 'og:url'),
    type: metaContent(html, 'og:type'),
    twitterCard: metaContent(html, 'twitter:card'),
    twitterTitle: metaContent(html, 'twitter:title'),
    twitterDescription: metaContent(html, 'twitter:description'),
    twitterImage: metaContent(html, 'twitter:image'),
    canonical: linkHref(html, 'canonical'),
    metaDescription,
    htmlTitle,
  };
}
