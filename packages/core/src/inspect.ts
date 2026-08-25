import { FetchRejectedError, type Fetcher } from './fetcher.js';
import { parseOgTags } from './parse.js';
import { PLATFORMS, type Platform } from './platforms.js';
import type { Agreement, ComparedField, InspectResult, PlatformResult } from './types.js';

export interface InspectOptions {
  /** Where the network lives. See `@linkforty/og-node` for the Node adapter. */
  fetcher: Fetcher;
  /** Override which platforms to check. Defaults to all of `PLATFORMS`. */
  platforms?: readonly Platform[];
  /** Per-request timeout, passed through to the fetcher. */
  timeoutMs?: number;
  /** Redirect hop cap, passed through to the fetcher. */
  maxHops?: number;
}

/**
 * Statuses that mean "this site refused this user-agent", not "this site shows
 * this user-agent something different".
 *
 * Keeping these out of the divergence calculation is what stops the tool crying
 * wolf: plenty of ordinary sites sit behind a WAF that 403s anything it does
 * not recognise, and calling that a metadata mismatch would be wrong.
 */
const BLOCKED_STATUSES = new Set([401, 403, 429]);

/** The fields whose disagreement actually changes what a share card looks like. */
const COMPARED_FIELDS: readonly ComparedField[] = [
  'title',
  'description',
  'image',
  'twitterCard',
  'canonical',
];

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_HOPS = 5;

async function inspectOne(
  url: string,
  platform: Platform,
  options: InspectOptions,
): Promise<PlatformResult> {
  const base = {
    platform,
    chain: [],
    finalUrl: null,
    finalStatus: null,
    tags: null,
    error: null,
  } satisfies Omit<PlatformResult, 'outcome'> & { outcome?: never };

  try {
    const result = await options.fetcher(url, {
      userAgent: platform.userAgent,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxHops: options.maxHops ?? DEFAULT_MAX_HOPS,
    });

    const shared = {
      platform,
      chain: result.chain,
      finalUrl: result.finalUrl,
      finalStatus: result.finalStatus,
    };

    if (BLOCKED_STATUSES.has(result.finalStatus)) {
      return { ...shared, outcome: 'blocked', tags: null, error: null };
    }

    if (result.finalStatus < 200 || result.finalStatus >= 300) {
      return {
        ...shared,
        outcome: 'error',
        tags: null,
        error: `Responded ${result.finalStatus}`,
      };
    }

    return { ...shared, outcome: 'ok', tags: parseOgTags(result.body), error: null };
  } catch (err) {
    // A rejected fetch (blocked address, bad protocol, too many hops) and a
    // network failure both land here. One platform failing must never take the
    // others down — that is why each is caught individually.
    const message =
      err instanceof FetchRejectedError || err instanceof Error
        ? err.message
        : 'Unknown fetch failure';

    return { ...base, outcome: 'error', error: message };
  }
}

/**
 * Compares the fields that decide what a card looks like, across platforms that
 * actually returned a page.
 *
 * Fewer than two `ok` platforms means there is nothing to compare, so the
 * honest answer is "they agree" with no differing fields — not a false alarm.
 */
function computeAgreement(results: readonly PlatformResult[]): Agreement {
  const usable = results.filter((r) => r.outcome === 'ok' && r.tags !== null);
  if (usable.length < 2) {
    return { identical: true, differingFields: [] };
  }

  const differingFields = COMPARED_FIELDS.filter((field) => {
    const first = usable[0]?.tags?.[field] ?? null;
    return usable.some((r) => (r.tags?.[field] ?? null) !== first);
  });

  return { identical: differingFields.length === 0, differingFields };
}

/**
 * Fetches `url` once per platform and reports what each one saw.
 *
 * Platforms run concurrently and are settled independently, so a single slow or
 * hostile host degrades one row rather than the whole result.
 */
export async function inspect(url: string, options: InspectOptions): Promise<InspectResult> {
  const platforms = options.platforms ?? PLATFORMS;
  const platformResults = await Promise.all(platforms.map((p) => inspectOne(url, p, options)));

  return {
    url,
    platforms: platformResults,
    agreement: computeAgreement(platformResults),
  };
}
