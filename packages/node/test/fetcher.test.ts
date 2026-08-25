import { promises as dns } from 'node:dns';
import { FetchRejectedError } from '@linkforty/og-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNodeFetcher } from '../src/fetcher.js';

/**
 * DNS and fetch are both stubbed — these assert the guard's control flow, not
 * the network. The redirect-to-private case is the one that matters most: it is
 * the bypass a first-URL-only check would miss.
 */

const OPTIONS = { userAgent: 'test-agent', timeoutMs: 1000, maxHops: 5 };

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html' } });
}

function redirectResponse(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

/** Maps hostname -> resolved addresses, so a test can shape the topology. */
function stubDns(map: Record<string, string[]>): void {
  vi.spyOn(dns, 'lookup').mockImplementation((async (hostname: string) => {
    const addresses = map[hostname];
    if (!addresses) throw new Error(`no stub for ${hostname}`);
    return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  }) as unknown as typeof dns.lookup);
}

const fetchSpy = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createNodeFetcher', () => {
  it('fetches a public host and returns the body', async () => {
    stubDns({ 'example.com': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(htmlResponse('<title>Hello</title>'));

    const result = await createNodeFetcher()('https://example.com/page', OPTIONS);

    expect(result.finalStatus).toBe(200);
    expect(result.body).toContain('Hello');
    expect(result.chain).toHaveLength(1);
  });

  it('refuses a private address without issuing a request', async () => {
    stubDns({ 'internal.test': ['10.0.0.5'] });

    await expect(createNodeFetcher()('http://internal.test/', OPTIONS)).rejects.toThrow(
      FetchRejectedError,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a host that resolves to both a public and a private address', async () => {
    // Otherwise the guard would pass or fail depending on resolver ordering.
    stubDns({ 'split.test': ['93.184.216.34', '169.254.169.254'] });

    await expect(createNodeFetcher()('https://split.test/', OPTIONS)).rejects.toThrow(
      /non-public address/,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a redirect into private address space', async () => {
    // THE regression test. The first URL is entirely legitimate; the redirect
    // is the attack. A fetcher that checked only the initial URL would follow
    // this straight into the cloud metadata endpoint.
    stubDns({
      'public.test': ['93.184.216.34'],
      '169.254.169.254': ['169.254.169.254'],
    });
    fetchSpy.mockResolvedValueOnce(redirectResponse('http://169.254.169.254/latest/meta-data/'));

    await expect(createNodeFetcher()('https://public.test/', OPTIONS)).rejects.toThrow(
      /non-public address/,
    );

    // The first hop was made; the second was refused before leaving the process.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('refuses a non-http protocol', async () => {
    await expect(createNodeFetcher()('file:///etc/passwd', OPTIONS)).rejects.toThrow(
      /Unsupported protocol/,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('records every hop of a redirect chain', async () => {
    stubDns({ 'a.test': ['93.184.216.34'], 'b.test': ['93.184.216.35'] });
    fetchSpy
      .mockResolvedValueOnce(redirectResponse('https://b.test/final'))
      .mockResolvedValueOnce(htmlResponse('<title>Arrived</title>'));

    const result = await createNodeFetcher()('https://a.test/start', OPTIONS);

    expect(result.chain).toHaveLength(2);
    expect(result.chain[0]?.status).toBe(302);
    expect(result.chain[0]?.location).toBe('https://b.test/final');
    expect(result.chain[1]?.status).toBe(200);
    expect(result.finalUrl).toBe('https://b.test/final');
  });

  it('enforces the hop cap', async () => {
    stubDns({ 'loop.test': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(redirectResponse('https://loop.test/again'));

    await expect(
      createNodeFetcher()('https://loop.test/', { ...OPTIONS, maxHops: 2 }),
    ).rejects.toThrow(/More than 2 redirects/);
  });

  it('truncates an oversized body', async () => {
    stubDns({ 'big.test': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(htmlResponse('x'.repeat(5000)));

    const result = await createNodeFetcher({ maxBytes: 1000 })('https://big.test/', OPTIONS);

    expect(result.body.length).toBeLessThanOrEqual(1000);
  });

  it('sends the platform user-agent and no credentials', async () => {
    stubDns({ 'example.com': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(htmlResponse('<title>x</title>'));

    await createNodeFetcher()('https://example.com/', OPTIONS);

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(init.credentials).toBeUndefined();
    expect(headers['User-Agent']).toBe('test-agent');
    expect(Object.keys(headers)).toEqual(['User-Agent', 'Accept']);
    expect(init.redirect).toBe('manual');
  });
});

describe('binary bodies', () => {
  it('returns the original bytes alongside the decoded text', async () => {
    // A PNG's first byte is 0x89, which is not valid UTF-8 on its own — it
    // decodes to U+FFFD and is unrecoverable from the string. Fetching an image
    // through this fetcher has to be possible, or a caller that needs one is
    // pushed into writing a second, unguarded fetcher.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    stubDns({ 'img.test': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(new Response(png, { status: 200 }));

    const result = await createNodeFetcher()('https://img.test/a.png', OPTIONS);

    expect(result.bodyBytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.bodyBytes as Uint8Array)).toEqual(Array.from(png));
    // The decoded string has already lost the data, which is the whole point.
    expect(new TextEncoder().encode(result.body).length).not.toBe(png.length);
  });

  it('still decodes text bodies correctly', async () => {
    stubDns({ 'example.com': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(htmlResponse('<title>Héllo wörld</title>'));

    const result = await createNodeFetcher()('https://example.com/', OPTIONS);

    expect(result.body).toContain('Héllo wörld');
  });

  it('caps bytes as well as text', async () => {
    stubDns({ 'big.test': ['93.184.216.34'] });
    fetchSpy.mockResolvedValue(htmlResponse('x'.repeat(5000)));

    const result = await createNodeFetcher({ maxBytes: 1000 })('https://big.test/', OPTIONS);

    expect((result.bodyBytes as Uint8Array).length).toBeLessThanOrEqual(1000);
  });
});
