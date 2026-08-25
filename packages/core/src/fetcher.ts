import type { Hop } from './types.js';

/**
 * The seam that keeps this package runtime-agnostic.
 *
 * Core does no I/O of its own. A Node consumer passes the fetcher from
 * `@linkforty/og-node`, which resolves every hop and refuses private address
 * space; a Workers consumer would pass something else entirely, because
 * Workers has no `node:dns`. Putting the network behind this interface is what
 * lets one engine serve both.
 */
export interface FetchResult {
  /** Every hop, in order, including the final one. */
  chain: Hop[];
  finalUrl: string;
  finalStatus: number;
  /** Response body decoded as text, possibly truncated by the adapter. */
  body: string;
  /**
   * The same body before decoding.
   *
   * `body` is UTF-8 decoded, which is lossy for anything that is not text — an
   * image fetched through this interface cannot be recovered from it. Adapters
   * therefore expose the raw bytes too, so a caller that wants an image (to
   * composite into a generated card, say) can use the same guarded fetcher as
   * everything else rather than standing up a second, unguarded one.
   *
   * Optional so a custom adapter that only ever handles text stays valid.
   */
  bodyBytes?: Uint8Array;
}

export interface FetchOptions {
  userAgent: string;
  timeoutMs: number;
  maxHops: number;
}

export type Fetcher = (url: string, options: FetchOptions) => Promise<FetchResult>;

/**
 * Thrown by an adapter that refuses to make a request at all — a blocked
 * address, a disallowed protocol, too many hops.
 *
 * Distinct from a network failure so a consumer can tell "we would not fetch
 * this" from "we tried and it did not work". Core treats both as
 * `outcome: 'error'`, but the message reaches the user either way.
 */
export class FetchRejectedError extends Error {
  override readonly name = 'FetchRejectedError';
}
