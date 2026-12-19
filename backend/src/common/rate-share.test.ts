import { describe, expect, it } from 'vitest';
import { addressKey } from './rate-share.js';

// The custom rate-limit key generators replace the plugin's default, so they must group addresses
// the same way it does (ADR-0062): IPv6 by /64, IPv4-mapped IPv6 as plain IPv4.
describe('addressKey', () => {
  it('keeps IPv4 as it is', () => {
    expect(addressKey('10.1.2.3')).toBe('10.1.2.3');
  });

  it('maps IPv4-mapped IPv6 to IPv4', () => {
    expect(addressKey('::ffff:10.1.2.3')).toBe('10.1.2.3');
    expect(addressKey('::FFFF:10.1.2.3')).toBe('10.1.2.3');
  });

  it('groups IPv6 by its /64 prefix', () => {
    expect(addressKey('2001:db8::1')).toBe(addressKey('2001:db8::2'));
    expect(addressKey('2001:db8::1')).toBe(addressKey('2001:0DB8:0:0:ffff:1:2:3'));
    expect(addressKey('2001:db8::1')).not.toBe(addressKey('2001:db8:0:1::1'));
    expect(addressKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
  });

  it('ignores a zone id', () => {
    expect(addressKey('fe80::1%eth0')).toBe(addressKey('fe80::2'));
  });
});
