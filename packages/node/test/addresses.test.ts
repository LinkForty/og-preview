import { describe, expect, it } from 'vitest';
import { isBlockedAddress } from '../src/addresses.js';

/**
 * The SSRF guard's boundaries. Both directions are load-bearing: a false
 * negative exposes the internal network, a false positive silently blocks
 * chunks of the public internet.
 */

const BLOCKED = [
  ['loopback', '127.0.0.1'],
  ['loopback, high octet', '127.1.2.3'],
  ['loopback v6', '::1'],
  ['private 10/8', '10.1.2.3'],
  ['private 172.16/12 low edge', '172.16.0.1'],
  ['private 172.16/12 high edge', '172.31.255.255'],
  ['private 192.168/16', '192.168.1.1'],
  ['link-local / cloud metadata', '169.254.169.254'],
  ['link-local v6', 'fe80::1'],
  ['link-local v6, upper end of /10', 'febf::1'],
  ['unique-local v6', 'fc00::1'],
  ['unique-local v6, upper end of /7', 'fdff::1'],
  ['unspecified v4', '0.0.0.0'],
  ['unspecified v6', '::'],
  ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
  ['IPv4-mapped metadata', '::ffff:169.254.169.254'],
  ['not an address at all', 'not-an-ip'],
] as const;

const ALLOWED = [
  ['Google DNS', '8.8.8.8'],
  ['Cloudflare DNS', '1.1.1.1'],
  ['Cloudflare v6', '2606:4700::1111'],
  ['just below 172.16/12', '172.15.0.1'],
  ['just above 172.16/12', '172.32.0.1'],
  ['11/8 is public', '11.0.0.1'],
  ['126/8 is public', '126.0.0.1'],
  ['128/8 is public', '128.0.0.1'],
] as const;

describe('isBlockedAddress', () => {
  it.each(BLOCKED)('blocks %s', (_label, ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(ALLOWED)('allows %s', (_label, ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });

  it('fails closed on an unparseable value', () => {
    // A guard that returns false when it does not understand its input is not
    // a guard. Anything unrecognised must be refused.
    expect(isBlockedAddress('')).toBe(true);
    expect(isBlockedAddress('999.999.999.999')).toBe(true);
    expect(isBlockedAddress('10.0.0')).toBe(true);
  });
});
