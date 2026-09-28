import crypto from 'crypto';
import { safeHash } from './security';
import { deliverSecret } from './secretDelivery';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export function isSbuEmail(email) {
  const value = String(email || '').toLowerCase();
  return value.endsWith('@stonybrook.edu') || value.endsWith('.stonybrook.edu');
}

export function hashVerificationToken(token) {
  return safeHash(`email-verification:${token}`);
}

// Stores a hashed single-use token on the user and sends the plaintext
// out-of-band. The caller must save the user afterwards.
export async function issueEmailVerification(user) {
  const token = crypto.randomBytes(24).toString('hex');
  user.emailVerificationTokenHash = hashVerificationToken(token);
  user.emailVerificationExpiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  await deliverSecret({
    userId: String(user._id),
    email: user.email,
    kind: 'email_verification',
    secret: token,
    expiresAt: user.emailVerificationExpiresAt
  });
}
