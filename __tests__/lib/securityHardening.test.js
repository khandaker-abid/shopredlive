/**
 * @jest-environment node
 */
import {
  MFA_MAX_ATTEMPTS,
  checkRateLimit,
  createMfaChallenge,
  getRequestIp,
  verifyMfaChallenge,
} from '@/lib/security';

function reqWithXff(value) {
  return { headers: { get: (name) => (name === 'x-forwarded-for' ? value : null) } };
}

describe('getRequestIp', () => {
  const original = process.env.TRUSTED_PROXY_HOPS;
  afterEach(() => {
    if (original === undefined) delete process.env.TRUSTED_PROXY_HOPS;
    else process.env.TRUSTED_PROXY_HOPS = original;
  });

  it('uses the address appended by the trusted proxy, not a client-supplied one', () => {
    delete process.env.TRUSTED_PROXY_HOPS;
    expect(getRequestIp(reqWithXff('6.6.6.6, 203.0.113.9'))).toBe('203.0.113.9');
  });

  it('honours TRUSTED_PROXY_HOPS', () => {
    process.env.TRUSTED_PROXY_HOPS = '2';
    expect(getRequestIp(reqWithXff('6.6.6.6, 203.0.113.9, 10.0.0.1'))).toBe('203.0.113.9');
  });

  it('ignores X-Forwarded-For when hops is 0', () => {
    process.env.TRUSTED_PROXY_HOPS = '0';
    expect(getRequestIp(reqWithXff('6.6.6.6'))).toBe('0.0.0.0');
  });
});

describe('checkRateLimit with a custom key', () => {
  it('shares one budget across client addresses', () => {
    const results = ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((ip) =>
      checkRateLimit({ req: reqWithXff(ip), name: 'test-account', key: 'acct-1', max: 2 })
    );
    expect(results.map((r) => r.allowed)).toEqual([true, true, false]);
  });
});

describe('MFA challenges', () => {
  function newUser() {
    return { _id: 'u1', mfa: {} };
  }

  it('issues six-digit codes', () => {
    const { code } = createMfaChallenge(newUser(), {});
    expect(code).toMatch(/^\d{6}$/);
  });

  it('accepts the right code', () => {
    const user = newUser();
    const { challengeId, code } = createMfaChallenge(user, {});
    expect(verifyMfaChallenge(user, challengeId, code).valid).toBe(true);
  });

  it(`burns the challenge after ${MFA_MAX_ATTEMPTS} wrong codes`, () => {
    const user = newUser();
    const { challengeId, code } = createMfaChallenge(user, {});
    const wrong = code === '000000' ? '111111' : '000000';
    let result;
    for (let i = 0; i < MFA_MAX_ATTEMPTS; i += 1) {
      result = verifyMfaChallenge(user, challengeId, wrong);
    }
    expect(result.reason).toBe('too_many_attempts');
    expect(user.mfa.activeChallengeId).toBeNull();
    expect(verifyMfaChallenge(user, challengeId, code).valid).toBe(false);
  });
});
