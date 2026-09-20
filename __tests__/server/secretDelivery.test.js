/**
 * @jest-environment node
 */
const { deliverSecret } = require('../../server/lib/secretDelivery');

const ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ENV };
  jest.restoreAllMocks();
  delete global.fetch;
});

describe('deliverSecret', () => {
  it('logs server-side only in development when SignalHouse is not configured', async () => {
    delete process.env.SIGNALHOUSE_API_KEY;
    process.env.NODE_ENV = 'development';
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const result = await deliverSecret({ userId: 'u1', email: 'a@b.edu', kind: 'mfa_code', secret: '123456' });
    expect(result).toEqual({ delivered: true, channel: 'dev-log' });
    expect(log.mock.calls[0][0]).toContain('123456');
  });

  it('never logs the secret in production without a channel', async () => {
    delete process.env.SIGNALHOUSE_API_KEY;
    process.env.NODE_ENV = 'production';
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const result = await deliverSecret({ userId: 'u1', kind: 'password_reset', secret: 'tok-abc' });
    expect(result.delivered).toBe(false);
    expect(log).not.toHaveBeenCalled();
    expect(err.mock.calls.flat().join(' ')).not.toContain('tok-abc');
  });

  it('sends through SignalHouse to the user private channel when configured', async () => {
    process.env.SIGNALHOUSE_API_KEY = 'key';
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
    const result = await deliverSecret({ userId: 'u9', kind: 'mfa_code', secret: '654321' });
    expect(result.channel).toBe('signalhouse');
    expect(global.fetch.mock.calls[0][0]).toContain('/channels/secure_u9/messages');
  });
});
