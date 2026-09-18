import {
  BACKEND_URL,
  cachedFetch,
  clearCache,
  installAuthFetch,
  setAuthToken,
  shouldAttachAuth,
} from '@/lib/api';

describe('session token attachment', () => {
  let underlying;

  beforeEach(() => {
    clearCache();
    setAuthToken(null);
    underlying = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
    global.fetch = underlying;
    window.fetch = underlying;
  });

  it('only targets our own backends', () => {
    expect(shouldAttachAuth(`${BACKEND_URL}/user/1`)).toBe(true);
    expect(shouldAttachAuth('/api/payments/create-intent')).toBe(true);
    expect(shouldAttachAuth('https://api.stripe.com/v1/x')).toBe(false);
    expect(shouldAttachAuth(undefined)).toBe(false);
  });

  it('cachedFetch sends the bearer token when set', async () => {
    setAuthToken('tok.sig');
    await cachedFetch(`${BACKEND_URL}/notifications/1`);
    expect(underlying.mock.calls[0][1].headers.Authorization).toBe('Bearer tok.sig');
  });

  it('cachedFetch omits Authorization when logged out', async () => {
    await cachedFetch(`${BACKEND_URL}/products`);
    expect(underlying.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('does not share cached responses between sessions', async () => {
    setAuthToken('first.token-aaaaaaaaaaaa');
    await cachedFetch(`${BACKEND_URL}/orders/user/1`);
    setAuthToken('second.token-bbbbbbbbbbbb');
    await cachedFetch(`${BACKEND_URL}/orders/user/1`);
    expect(underlying).toHaveBeenCalledTimes(2);
  });

  it('installAuthFetch adds the header to direct backend fetches only', async () => {
    installAuthFetch();
    setAuthToken('tok.sig');
    await window.fetch(`${BACKEND_URL}/user/1`, { headers: { 'Content-Type': 'application/json' } });
    await window.fetch('https://example.com/other');

    const first = underlying.mock.calls[0][1].headers;
    expect(first.get('Authorization')).toBe('Bearer tok.sig');
    expect(first.get('Content-Type')).toBe('application/json');
    expect(underlying.mock.calls[1][1]).toEqual({});
  });
});
