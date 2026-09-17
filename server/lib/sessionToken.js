// Signed session tokens shared by the Next auth routes and the Express API.
//
// Format: base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload, AUTH_SECRET))
// Payload: { sub: userId, adm: isAdmin, iat, exp } (seconds since epoch)
//
// Built on Node's crypto module only so that no new dependency is needed.
// CommonJS so Express can require() it and Next can import it.

const crypto = require('crypto');

const DEV_FALLBACK_SECRET = 'shopredlive-dev-only-auth-secret-change-me';
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60;

let warnedAboutDevSecret = false;

function getSecret() {
    const configured = process.env.AUTH_SECRET;
    if (configured && configured.length >= 16) return configured;
    if (process.env.NODE_ENV === 'production') {
        throw new Error('AUTH_SECRET must be set (at least 16 characters) in production');
    }
    if (!warnedAboutDevSecret) {
        warnedAboutDevSecret = true;
        console.warn('[auth] AUTH_SECRET is not set; using an insecure development default. Set AUTH_SECRET before deploying.');
    }
    return DEV_FALLBACK_SECRET;
}

function getTtlSeconds() {
    const ttl = Number(process.env.AUTH_TOKEN_TTL_SECONDS);
    return Number.isFinite(ttl) && ttl > 0 ? Math.floor(ttl) : DEFAULT_TTL_SECONDS;
}

function base64url(input) {
    return Buffer.from(input).toString('base64url');
}

function sign(encodedPayload, secret) {
    return crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

function signSessionToken({ userId, isAdmin = false }, { ttlSeconds, now = Date.now() } = {}) {
    if (!userId) throw new Error('userId is required to sign a session token');
    const iat = Math.floor(now / 1000);
    const payload = {
        sub: String(userId),
        adm: Boolean(isAdmin),
        iat,
        exp: iat + (ttlSeconds || getTtlSeconds())
    };
    const encoded = base64url(JSON.stringify(payload));
    return `${encoded}.${sign(encoded, getSecret())}`;
}

// Returns { userId, isAdmin, exp } for a valid token, or null.
function verifySessionToken(token, { now = Date.now() } = {}) {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [encoded, signature] = parts;

    const expected = Buffer.from(sign(encoded, getSecret()));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;

    let payload;
    try {
        payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    } catch (e) {
        return null;
    }
    if (!payload || typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now) return null;

    return { userId: payload.sub, isAdmin: payload.adm === true, exp: payload.exp };
}

// Accepts an Express-style headers object or a Fetch Headers instance.
function readBearerToken(headers) {
    if (!headers) return null;
    const raw = typeof headers.get === 'function'
        ? headers.get('authorization')
        : (headers.authorization || headers.Authorization);
    if (typeof raw !== 'string') return null;
    const match = raw.match(/^Bearer\s+(\S+)$/i);
    return match ? match[1] : null;
}

module.exports = {
    signSessionToken,
    verifySessionToken,
    readBearerToken,
    DEV_FALLBACK_SECRET
};
