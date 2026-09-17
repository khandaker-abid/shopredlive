/**
 * @jest-environment node
 */
const {
  signSessionToken,
  verifySessionToken,
  readBearerToken,
} = require('../../server/lib/sessionToken');

const ORIGINAL_SECRET = process.env.AUTH_SECRET;

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-that-is-long-enough';
});

afterAll(() => {
  process.env.AUTH_SECRET = ORIGINAL_SECRET;
});

describe('signSessionToken / verifySessionToken', () => {
  it('round-trips userId and isAdmin', () => {
    const token = signSessionToken({ userId: 'abc123', isAdmin: true });
    expect(verifySessionToken(token)).toEqual(
      expect.objectContaining({ userId: 'abc123', isAdmin: true })
    );
  });

  it('defaults isAdmin to false', () => {
    const token = signSessionToken({ userId: 'u1' });
    expect(verifySessionToken(token).isAdmin).toBe(false);
  });

  it('rejects a token with a tampered payload', () => {
    const token = signSessionToken({ userId: 'u1', isAdmin: false });
    const [, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'u1', adm: true, iat: 0, exp: 9999999999 })).toString('base64url');
    expect(verifySessionToken(`${forged}.${sig}`)).toBeNull();
  });

  it('rejects a token signed with another secret', () => {
    const token = signSessionToken({ userId: 'u1' });
    process.env.AUTH_SECRET = 'a-completely-different-secret';
    expect(verifySessionToken(token)).toBeNull();
  });

  it('rejects an expired token', () => {
    const token = signSessionToken({ userId: 'u1' }, { ttlSeconds: 60, now: Date.now() - 120000 });
    expect(verifySessionToken(token)).toBeNull();
  });

  it('rejects malformed input', () => {
    expect(verifySessionToken(undefined)).toBeNull();
    expect(verifySessionToken('')).toBeNull();
    expect(verifySessionToken('a.b.c')).toBeNull();
    expect(verifySessionToken('onlyonepart')).toBeNull();
    expect(verifySessionToken('x'.repeat(5000))).toBeNull();
  });

  it('requires a userId', () => {
    expect(() => signSessionToken({})).toThrow();
  });

  it('refuses to use the dev fallback secret in production', () => {
    const env = process.env.NODE_ENV;
    delete process.env.AUTH_SECRET;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => signSessionToken({ userId: 'u1' })).toThrow(/AUTH_SECRET/);
    } finally {
      process.env.NODE_ENV = env;
    }
  });

  it('falls back to a dev secret with a warning outside production', () => {
    delete process.env.AUTH_SECRET;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const token = signSessionToken({ userId: 'u1' });
    expect(verifySessionToken(token).userId).toBe('u1');
    warn.mockRestore();
  });
});

describe('readBearerToken', () => {
  it('reads from a plain headers object', () => {
    expect(readBearerToken({ authorization: 'Bearer abc.def' })).toBe('abc.def');
  });

  it('reads from a Fetch Headers-like object', () => {
    const headers = { get: (name) => (name === 'authorization' ? 'bearer tok.sig' : null) };
    expect(readBearerToken(headers)).toBe('tok.sig');
  });

  it('returns null for missing or non-bearer headers', () => {
    expect(readBearerToken({})).toBeNull();
    expect(readBearerToken({ authorization: 'Basic xyz' })).toBeNull();
    expect(readBearerToken(null)).toBeNull();
  });
});
