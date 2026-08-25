import { describe, expect, it } from 'vitest';
import { FetchRejectedError, type Fetcher } from '../src/fetcher.js';
import { inspect } from '../src/inspect.js';
import { PLATFORMS } from '../src/platforms.js';

/**
 * Core does no I/O, so every case here runs against an injected fake fetcher —
 * no network, no timing, no flake.
 */

function page(title: string, extra = ''): string {
  return `<html><head><meta property="og:title" content="${title}">${extra}</head></html>`;
}

/** A fetcher whose response depends on which platform's user-agent asked. */
function fakeFetcher(
  perAgent: Record<string, { status?: number; body?: string; throws?: Error }>,
  fallback: { status?: number; body?: string } = { status: 200, body: page('Default') },
): Fetcher {
  return async (url, { userAgent }) => {
    const match = perAgent[userAgent] ?? fallback;
    if ('throws' in match && match.throws) throw match.throws;

    const status = match.status ?? 200;
    return {
      chain: [{ url, status, location: null }],
      finalUrl: url,
      finalStatus: status,
      body: match.body ?? '',
    };
  };
}

const FACEBOOK = PLATFORMS[0]?.userAgent as string;
const X = PLATFORMS[1]?.userAgent as string;

describe('inspect', () => {
  it('reports every platform', async () => {
    const result = await inspect('https://example.com', { fetcher: fakeFetcher({}) });

    expect(result.platforms).toHaveLength(PLATFORMS.length);
    expect(result.url).toBe('https://example.com');
    expect(result.platforms.every((p) => p.outcome === 'ok')).toBe(true);
  });

  it('reports agreement when every platform sees the same tags', async () => {
    const result = await inspect('https://example.com', { fetcher: fakeFetcher({}) });

    expect(result.agreement.identical).toBe(true);
    expect(result.agreement.differingFields).toEqual([]);
  });

  it('names the fields platforms disagree on', async () => {
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({ [X]: { body: page('Different') } }),
    });

    expect(result.agreement.identical).toBe(false);
    expect(result.agreement.differingFields).toEqual(['title']);
  });

  it('treats a 403 as blocked, not as divergence', async () => {
    // The distinction that keeps the tool from crying wolf: a large share of
    // the web 403s unknown bot user-agents, and that is not a metadata problem.
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({ [X]: { status: 403 } }),
    });

    const x = result.platforms.find((p) => p.platform.userAgent === X);
    expect(x?.outcome).toBe('blocked');
    expect(x?.error).toBeNull();
    expect(result.agreement.identical).toBe(true);
    expect(result.agreement.differingFields).toEqual([]);
  });

  it.each([401, 403, 429])('treats %i as blocked', async (status) => {
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({ [X]: { status } }),
    });
    expect(result.platforms.find((p) => p.platform.userAgent === X)?.outcome).toBe('blocked');
  });

  it('isolates a failing platform from the rest', async () => {
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({
        [X]: { throws: new FetchRejectedError('resolves to a non-public address') },
      }),
    });

    const x = result.platforms.find((p) => p.platform.userAgent === X);
    expect(x?.outcome).toBe('error');
    expect(x?.error).toBe('resolves to a non-public address');
    expect(x?.tags).toBeNull();

    // Everyone else still succeeded.
    const others = result.platforms.filter((p) => p.platform.userAgent !== X);
    expect(others.every((p) => p.outcome === 'ok')).toBe(true);
  });

  it('reports a non-2xx, non-blocked status as an error', async () => {
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({ [X]: { status: 500 } }),
    });

    const x = result.platforms.find((p) => p.platform.userAgent === X);
    expect(x?.outcome).toBe('error');
    expect(x?.error).toBe('Responded 500');
  });

  it('passes the redirect chain through intact', async () => {
    const fetcher: Fetcher = async (url) => ({
      chain: [
        { url, status: 302, location: 'https://final.example/' },
        { url: 'https://final.example/', status: 200, location: null },
      ],
      finalUrl: 'https://final.example/',
      finalStatus: 200,
      body: page('Arrived'),
    });

    const result = await inspect('https://start.example/', { fetcher });

    expect(result.platforms[0]?.chain).toHaveLength(2);
    expect(result.platforms[0]?.finalUrl).toBe('https://final.example/');
  });

  it('does not claim divergence when only one platform succeeded', async () => {
    // Nothing to compare against, so the honest answer is "they agree" rather
    // than a false alarm.
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher(
        { [FACEBOOK]: { status: 200, body: page('Only one') } },
        { status: 500 },
      ),
    });

    expect(result.agreement.identical).toBe(true);
    expect(result.agreement.differingFields).toEqual([]);
  });

  it('honours a platform subset', async () => {
    const result = await inspect('https://example.com', {
      fetcher: fakeFetcher({}),
      platforms: PLATFORMS.slice(0, 2),
    });

    expect(result.platforms).toHaveLength(2);
  });

  it('detects divergence in each compared field', async () => {
    const cases: Array<[string, string]> = [
      ['description', '<meta property="og:description" content="Only here">'],
      ['image', '<meta property="og:image" content="https://example.com/only.png">'],
      ['twitterCard', '<meta name="twitter:card" content="summary">'],
      ['canonical', '<link rel="canonical" href="https://example.com/only">'],
    ];

    for (const [field, extra] of cases) {
      const result = await inspect('https://example.com', {
        fetcher: fakeFetcher({ [X]: { body: page('Default', extra) } }),
      });
      expect(result.agreement.differingFields, field).toContain(field);
    }
  });
});

describe('PLATFORMS', () => {
  it('has no duplicate keys', () => {
    const keys = PLATFORMS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives every platform a non-empty user-agent', () => {
    for (const platform of PLATFORMS) {
      expect(platform.userAgent.length, platform.key).toBeGreaterThan(0);
    }
  });
});
