// Next.js side of session auth. The token format lives in
// server/lib/sessionToken.js so Express and Next share one implementation.
import sessionToken from '../../server/lib/sessionToken';

const { signSessionToken, verifySessionToken, readBearerToken } = sessionToken;

export function issueSessionToken(user) {
  return signSessionToken({ userId: String(user._id), isAdmin: Boolean(user.isAdmin) });
}

// Returns { userId, isAdmin, exp } for a valid bearer token, otherwise null.
export function getSession(req) {
  const token = readBearerToken(req?.headers);
  return token ? verifySessionToken(token) : null;
}

// Copies the caller's Authorization header for proxying to Express.
export function forwardAuthHeaders(req, headers = {}) {
  const authorization = req?.headers?.get?.('authorization');
  return authorization ? { ...headers, Authorization: authorization } : headers;
}
