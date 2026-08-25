/**
 * Address classification for the SSRF guard.
 *
 * Pure functions, no I/O, so the boundaries can be tested exhaustively — which
 * matters, because an off-by-one here either opens the internal network or
 * silently blocks a chunk of the public internet.
 */

/** Parses a dotted-quad into its four octets, or null if it is not IPv4. */
function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }

  return [octets[0] as number, octets[1] as number, octets[2] as number, octets[3] as number];
}

/**
 * Unwraps an IPv4-mapped IPv6 address (`::ffff:127.0.0.1`) to its IPv4 form.
 *
 * Without this, `::ffff:169.254.169.254` walks straight past an IPv4-only
 * check — a well-known bypass, and the reason this function exists.
 */
function unwrapIpv4Mapped(ip: string): string {
  const match = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  return match?.[1] ?? ip;
}

function isBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;

  if (a === 0) return true; // 0.0.0.0/8 — unspecified
  if (a === 127) return true; // 127.0.0.0/8 — loopback
  if (a === 10) return true; // 10.0.0.0/8 — private
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 — link-local, cloud metadata
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 — private

  // 172.16.0.0/12 is 172.16 through 172.31 inclusive. Implementing this as
  // "a === 172" is the common mistake: it would block 172.15.x and 172.32.x,
  // which are ordinary public addresses.
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;

  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0] as string;

  if (normalized === '::' || normalized === '::0') return true; // unspecified
  if (normalized === '::1') return true; // loopback

  // fe80::/10 — link-local. The /10 covers fe80 through febf.
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true;

  // fc00::/7 — unique-local. The /7 covers fc00 through fdff.
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;

  return false;
}

/**
 * True when an address must not be fetched.
 *
 * Covers loopback, private, link-local, unique-local, unspecified and
 * IPv4-mapped forms of all of the above.
 */
export function isBlockedAddress(ip: string): boolean {
  const candidate = unwrapIpv4Mapped(ip.trim());

  const ipv4 = parseIpv4(candidate);
  if (ipv4) return isBlockedIpv4(ipv4);

  if (candidate.includes(':')) return isBlockedIpv6(candidate);

  // Unrecognised format — refuse rather than guess. A guard that fails open is
  // not a guard.
  return true;
}
