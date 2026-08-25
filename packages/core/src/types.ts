import type { Platform } from './platforms.js';

/** One hop in a redirect chain. */
export interface Hop {
  url: string;
  status: number;
  /** The `Location` header, when this hop redirected. */
  location: string | null;
}

/**
 * The metadata a scraper reads off a page.
 *
 * Every field is `string | null` rather than optional — a consumer rendering a
 * findings list needs "we looked and it was absent" to be distinguishable from
 * "we did not look".
 */
export interface OgTags {
  /** `og:title`, falling back to `<title>`. */
  title: string | null;
  /** `og:description`, falling back to `<meta name="description">`. */
  description: string | null;
  image: string | null;
  imageAlt: string | null;
  siteName: string | null;
  url: string | null;
  type: string | null;
  twitterCard: string | null;
  twitterTitle: string | null;
  twitterDescription: string | null;
  twitterImage: string | null;
  canonical: string | null;
  /** The raw `<meta name="description">`, before any fallback is applied. */
  metaDescription: string | null;
  /** The raw `<title>`, before any fallback is applied. */
  htmlTitle: string | null;
}

/**
 * How a single platform's fetch ended.
 *
 * `blocked` is deliberately separate from `error`. A large share of the web
 * answers unknown bot user-agents with a 401/403/429, and reporting that as
 * "this platform sees different metadata" would make the tool wrong on
 * perfectly ordinary sites. Blocked platforms are excluded from the agreement
 * calculation entirely.
 */
export type Outcome = 'ok' | 'blocked' | 'error';

export interface PlatformResult {
  platform: Platform;
  /** Every hop, in order. Length > 1 means the URL redirected. */
  chain: Hop[];
  finalUrl: string | null;
  finalStatus: number | null;
  outcome: Outcome;
  /** Parsed tags. `null` unless `outcome` is `'ok'`. */
  tags: OgTags | null;
  /** Failure reason. `null` unless `outcome` is `'error'`. */
  error: string | null;
}

/** The fields compared across platforms when deciding whether they agree. */
export type ComparedField = 'title' | 'description' | 'image' | 'twitterCard' | 'canonical';

export interface Agreement {
  /** True when every `ok` platform saw the same values for every compared field. */
  identical: boolean;
  /** The compared fields on which `ok` platforms disagreed. Empty when identical. */
  differingFields: ComparedField[];
}

export interface InspectResult {
  url: string;
  platforms: PlatformResult[];
  agreement: Agreement;
}
