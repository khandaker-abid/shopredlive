// Express authentication / authorization middleware.
//
// requireAuth   - 401 unless the request carries a valid "Authorization: Bearer <token>".
//                 Sets req.auth = { userId, isAdmin, exp }.
// optionalAuth  - sets req.auth when a valid token is present, otherwise continues anonymously.
// requireSelf   - 403 unless req.auth.userId matches the route param (default ":id").
//                 Admins are allowed through when allowAdmin is true.
// requireAdmin  - 403 unless the caller is an admin. The token claim is re-checked against
//                 the database (when a UserModel is supplied) so revoked admins lose access
//                 before their token expires.

const { verifySessionToken, readBearerToken } = require('../lib/sessionToken');

function authenticate(req) {
    const token = readBearerToken(req.headers);
    return token ? verifySessionToken(token) : null;
}

function requireAuth(req, res, next) {
    const auth = authenticate(req);
    if (!auth) return res.status(401).json({ error: 'Authentication required' });
    req.auth = auth;
    next();
}

function optionalAuth(req, res, next) {
    const auth = authenticate(req);
    if (auth) req.auth = auth;
    next();
}

function requireSelf(paramName = 'id', { allowAdmin = false } = {}) {
    return function requireSelfMiddleware(req, res, next) {
        if (!req.auth) return res.status(401).json({ error: 'Authentication required' });
        if (String(req.auth.userId) === String(req.params[paramName])) return next();
        if (allowAdmin && req.auth.isAdmin) return next();
        return res.status(403).json({ error: 'Forbidden' });
    };
}

function createRequireAdmin(UserModel) {
    return async function requireAdmin(req, res, next) {
        if (!req.auth) return res.status(401).json({ error: 'Authentication required' });
        if (!req.auth.isAdmin) return res.status(403).json({ error: 'Admin access required' });
        if (!UserModel) return next();
        try {
            const actor = await UserModel.findById(req.auth.userId).select('isAdmin name actualName moderation').lean();
            if (!actor || !actor.isAdmin || actor.moderation?.status === 'banned') {
                return res.status(403).json({ error: 'Admin access required' });
            }
            req.admin = actor;
            next();
        } catch (error) {
            next(error);
        }
    };
}

function isSelf(req, userId) {
    return Boolean(req.auth && userId && String(req.auth.userId) === String(userId));
}

module.exports = {
    authenticate,
    requireAuth,
    optionalAuth,
    requireSelf,
    createRequireAdmin,
    isSelf
};
