import { promises as dns } from 'node:dns';
import { FetchRejectedError, type FetchResult, type Fetcher, type Hop } from '@linkforty/og-core';
import { isBlockedAddress } from './addresses.js';

/**
 * The Node fetcher, built to be safe to point at untrusted input.
 *
 * The consumer of this package is typically a public, unauthenticated endpoint
 * that takes a URL from a stranger and fetches it server-side. That is a
 * textbook SSRF primitive: submit a URL, the server fetches it from inside the
 * network, and the body comes back to you. So:
 *
 *   - only http and https
 *   - every hostname resolved and checked BEFORE the request
 *   - the check re-run on every redirect hop, because any open redirect defeats
 *     a first-URL-only check
 *   - hop count, timeout and body size all capped
 *   - no cookies, no auth headers, nothing forwarded from the calling request
 *
 * Known limitation, accepted deliberately: DNS rebinding is not closed. A
 * hostname can resolve to a public address when we look it up and a private one
 * when `fetch` resolves it again moments later. Closing that properly means
 * pinning the resolved IP and overriding the TLS SNI host, which is
 * disproportionate for a tool whose worst case is disclosing one truncated GET
 * body. It is a decision, not an oversight.
 */

const DEFAULT_MAX_BYTES = 512 * 1024;

export interface NodeFetcherOptions {
  /** Cap on how much of the body to read. Open Graph tags live in the head. */
  maxBytes?: number;
}

/** Resolves a hostname and refuses it if ANY address it maps to is blocked. */
async function assertHostAllowed(hostname: string): Promise<void> {
  let addresses: Array<{ address: string }>;

  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new FetchRejectedError(`Could not resolve ${hostname}`);
  }

  if (addresses.length === 0) {
    throw new FetchRejectedError(`Could not resolve ${hostname}`);
  }

  // Every address, not just the first. A host that publishes both a public and
  // a private record would otherwise slip through whenever the resolver
  // happened to order the public one first.
  for (const { address } of addresses) {
    if (isBlockedAddress(address)) {
      throw new FetchRejectedError(`${hostname} resolves to a non-public address`);
    }
  }
}

function assertProtocolAllowed(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new FetchRejectedError(`Unsupported protocol: ${url.protocol}`);
  }
}

/**
 * Reads a response body as bytes, stopping once `maxBytes` have been consumed.
 *
 * Bytes rather than text: decoding here would be lossy for anything that is not
 * UTF-8, and a caller fetching an image through this same guarded path could
 * never recover the original from a decoded string. Text callers decode from
 * this, which costs one pass and keeps one code path.
 */
async function readCappedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const body = response.body;
  if (!body) return new Uint8Array(0);

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      chunks.push(value);
    }
  } finally {
    // Stop the transfer rather than draining a hostile or enormous response.
    await reader.cancel().catch(() => {});
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined.subarray(0, maxBytes);
}

export function createNodeFetcher(options: NodeFetcherOptions = {}): Fetcher {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

  return async function nodeFetcher(url, { userAgent, timeoutMs, maxHops }): Promise<FetchResult> {
    const chain: Hop[] = [];
    let current: URL;

    try {
      current = new URL(url);
    } catch {
      throw new FetchRejectedError(`Not a valid URL: ${url}`);
    }

    for (let hop = 0; hop <= maxHops; hop++) {
      assertProtocolAllowed(current);
      await assertHostAllowed(current.hostname);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let response: Response;
      try {
        response = await fetch(current, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
            Accept: 'text/html,application/xhtml+xml',
          },
        });
      } finally {
        clearTimeout(timer);
      }

      const location = response.headers.get('location');
      chain.push({ url: current.toString(), status: response.status, location });

      const isRedirect = response.status >= 300 && response.status < 400 && location;
      if (!isRedirect) {
        return {
          chain,
          finalUrl: current.toString(),
          finalStatus: response.status,
          ...toBody(await readCappedBytes(response, maxBytes)),
        };
      }

      // Resolve relative Location headers against the URL we just requested.
      try {
        current = new URL(location, current);
      } catch {
        throw new FetchRejectedError(`Invalid redirect target: ${location}`);
      }
      // Loop continues — and re-checks protocol and address for the new host.
      // This is the control that matters: a public URL redirecting to
      // 169.254.169.254 is refused here, on the hop, not at the start.
    }

    throw new FetchRejectedError(`More than ${maxHops} redirects`);
  };
}

/**
 * Presents one read as both shapes: decoded text for the Open Graph parser,
 * and the original bytes for callers that need the file itself.
 */
function toBody(bytes: Uint8Array): { body: string; bodyBytes: Uint8Array } {
  return { body: new TextDecoder().decode(bytes), bodyBytes: bytes };
}
