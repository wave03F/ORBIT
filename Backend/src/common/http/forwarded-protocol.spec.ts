import type { Request } from 'express';
import { isExternallyHttps } from './forwarded-protocol';

function requestWith(secure: boolean, forwarded?: string | string[]): Request {
  return {
    secure,
    headers: forwarded === undefined ? {} : { 'x-forwarded-proto': forwarded },
  } as unknown as Request;
}

describe('isExternallyHttps', () => {
  it('accepts a genuinely secure transport whether or not a proxy is trusted', () => {
    expect(isExternallyHttps(requestWith(true), false)).toBe(true);
    expect(isExternallyHttps(requestWith(true), true)).toBe(true);
  });

  it('rejects plain HTTP with no forwarded header', () => {
    expect(isExternallyHttps(requestWith(false), false)).toBe(false);
    expect(isExternallyHttps(requestWith(false), true)).toBe(false);
  });

  describe('with no trusted proxy', () => {
    it.each(['https', 'https, http', 'HTTPS', ' https ', 'https;q=1'])(
      'ignores a client-supplied %s header',
      (value) => {
        // The header is attacker-controlled on a directly exposed listener.
        expect(isExternallyHttps(requestWith(false, value), false)).toBe(false);
      },
    );

    it('ignores an array form header', () => {
      expect(isExternallyHttps(requestWith(false, ['https', 'http']), false)).toBe(false);
    });
  });

  describe('with a trusted proxy', () => {
    it.each([
      ['https', true],
      ['https, http', true],
      ['HTTPS', true],
      ['  https  ', true],
      ['http', false],
      ['http, https', false],
      ['', false],
      ['httpsx', false],
      ['ws', false],
    ])('reads %s as %s', (value, expected) => {
      expect(isExternallyHttps(requestWith(false, value), true)).toBe(expected);
    });

    it('reads only the leftmost value of an array form header', () => {
      expect(isExternallyHttps(requestWith(false, ['https', 'http']), true)).toBe(true);
      expect(isExternallyHttps(requestWith(false, ['http', 'https']), true)).toBe(false);
    });

    it('reads only the leftmost value of a comma-separated chain', () => {
      // A proxy chain appends to the right, so the leftmost entry is the
      // protocol the client used at the edge.
      expect(isExternallyHttps(requestWith(false, 'https, http, http'), true)).toBe(true);
      expect(isExternallyHttps(requestWith(false, 'http, https, https'), true)).toBe(false);
    });
  });
});
