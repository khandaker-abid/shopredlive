/**
 * @jest-environment node
 */
const { signSessionToken } = require('../../server/lib/sessionToken');
const {
  requireAuth,
  optionalAuth,
  requireSelf,
  createRequireAdmin,
} = require('../../server/middleware/auth');

process.env.AUTH_SECRET = 'middleware-test-secret-123456';

function mockRes() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function reqWith(token, params = {}) {
  return { headers: token ? { authorization: `Bearer ${token}` } : {}, params };
}

function mockUserModel(user) {
  return {
    findById: jest.fn(() => ({
      select: () => ({ lean: async () => user }),
    })),
  };
}

describe('requireAuth', () => {
  it('rejects anonymous requests with 401', () => {
    const res = mockRes();
    const next = jest.fn();
    requireAuth(reqWith(null), res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects invalid tokens with 401', () => {
    const res = mockRes();
    const next = jest.fn();
    requireAuth(reqWith('bogus.token'), res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('sets req.auth for a valid token', () => {
    const req = reqWith(signSessionToken({ userId: 'u1' }));
    const next = jest.fn();
    requireAuth(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
    expect(req.auth.userId).toBe('u1');
  });
});

describe('optionalAuth', () => {
  it('continues anonymously without a token', () => {
    const req = reqWith(null);
    const next = jest.fn();
    optionalAuth(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
    expect(req.auth).toBeUndefined();
  });

  it('sets req.auth with a valid token', () => {
    const req = reqWith(signSessionToken({ userId: 'u2' }));
    optionalAuth(req, mockRes(), jest.fn());
    expect(req.auth.userId).toBe('u2');
  });
});

describe('requireSelf', () => {
  it('allows the owner', () => {
    const req = { auth: { userId: 'u1' }, params: { id: 'u1' } };
    const next = jest.fn();
    requireSelf()(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
  });

  it('rejects another user with 403', () => {
    const req = { auth: { userId: 'u1' }, params: { id: 'u2' } };
    const res = mockRes();
    const next = jest.fn();
    requireSelf()(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('supports a custom param name and admin override', () => {
    const req = { auth: { userId: 'admin', isAdmin: true }, params: { userId: 'u2' } };
    const next = jest.fn();
    requireSelf('userId', { allowAdmin: true })(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
  });

  it('rejects unauthenticated requests with 401', () => {
    const res = mockRes();
    requireSelf()({ params: { id: 'u1' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('requireAdmin', () => {
  it('rejects non-admin tokens without hitting the database', async () => {
    const UserModel = mockUserModel({ isAdmin: true });
    const res = mockRes();
    const next = jest.fn();
    await createRequireAdmin(UserModel)({ auth: { userId: 'u1', isAdmin: false } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(UserModel.findById).not.toHaveBeenCalled();
  });

  it('rejects an admin claim that the database no longer backs', async () => {
    const res = mockRes();
    const next = jest.fn();
    await createRequireAdmin(mockUserModel({ isAdmin: false }))({ auth: { userId: 'u1', isAdmin: true } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('allows a current admin and exposes req.admin', async () => {
    const req = { auth: { userId: 'a1', isAdmin: true } };
    const next = jest.fn();
    await createRequireAdmin(mockUserModel({ isAdmin: true, name: 'mod' }))(req, mockRes(), next);
    expect(next).toHaveBeenCalled();
    expect(req.admin.name).toBe('mod');
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = mockRes();
    await createRequireAdmin(null)({}, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });
});
