import { NextResponse } from 'next/server';
import connectMongo from '../../../../lib/mongodb';
import UserModel from '../../../../models/User';
import NotificationModel from '../../../../models/Notification';
import {
  buildDeviceFingerprint,
  checkRateLimit,
  deriveGeoFromIp,
  getRequestIp,
  loginRiskSummary,
  updateKnownDevice,
  createMfaChallenge,
  verifyMfaChallenge,
  verifyCaptchaChallenge,
  safeHash
} from '../../../../lib/security';
import { issueSessionToken } from '../../../../lib/session';
import { deliverSecret } from '../../../../lib/secretDelivery';

export const runtime = 'nodejs';

function sanitizeUser(user) {
  const plain = user.toObject ? user.toObject() : user;
  delete plain.password;
  delete plain.passwordResetTokenHash;
  delete plain.passwordResetExpiresAt;
  if (plain.mfa) {
    delete plain.mfa.codeHash;
  }
  return plain;
}

async function recordLoginFailure(user) {
  user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
  if (user.failedLoginAttempts >= 5) {
    user.lockUntil = new Date(Date.now() + 30 * 60 * 1000);
  }
  await user.save();
}

export async function POST(req) {
  const rate = checkRateLimit({ req, name: 'auth-login', windowMs: 15 * 60 * 1000, max: 8 });
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Too many login attempts. Try again later.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil((rate.resetAt - Date.now()) / 1000)) } });
  }

  const body = await req.json();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const captcha = body.captcha || {};
  const mfaCode = String(body.mfaCode || '').trim();
  const mfaChallengeId = body.mfaChallengeId || '';

  await connectMongo();

  const user = await UserModel.findOne({ email }).select('+password');

  // The CAPTCHA may only be skipped on the second leg of an MFA sign-in, i.e.
  // when the id matches the challenge this account was issued after a
  // CAPTCHA-verified first leg. Any other request must solve one.
  const continuingMfa = Boolean(
    mfaChallengeId
    && user?.mfa?.activeChallengeId
    && user.mfa.activeChallengeId === mfaChallengeId
    && user.mfa.expiresAt && new Date(user.mfa.expiresAt).getTime() > Date.now()
  );
  if (!continuingMfa) {
    const captchaCheck = verifyCaptchaChallenge({ ...captcha, purpose: 'login' });
    if (!captchaCheck.valid) {
      return NextResponse.json({ error: 'CAPTCHA verification failed', reason: captchaCheck.reason }, { status: 400 });
    }
  }

  if (!user) {
    return NextResponse.json({ validEmail: false, validPassword: false, error: 'Invalid credentials' }, { status: 401 });
  }

  // An expired lock starts a fresh failure count.
  if (user.lockUntil && user.lockUntil.getTime() <= Date.now()) {
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
  }

  const passwordValid = await user.validatePassword(password);
  if (!passwordValid) {
    await recordLoginFailure(user);
    if (user.isLocked()) {
      return NextResponse.json({ error: 'Account locked. Please reset your password or try later.', lockedUntil: user.lockUntil }, { status: 423 });
    }
    return NextResponse.json({ validEmail: true, validPassword: false, error: 'Invalid credentials' }, { status: 401 });
  }

  const moderation = user.moderation || {};
  if (moderation.status === 'banned') {
    return NextResponse.json({ error: 'Account banned' }, { status: 403 });
  }
  if (moderation.status === 'suspended') {
    if (!moderation.suspendedUntil || moderation.suspendedUntil.getTime() > Date.now()) {
      return NextResponse.json({ error: 'Account suspended', suspendedUntil: moderation.suspendedUntil }, { status: 403 });
    }
  }

  const ip = getRequestIp(req);
  const deviceFingerprint = buildDeviceFingerprint(req);
  const geo = deriveGeoFromIp(ip);
  const risk = loginRiskSummary(user, {
    ip,
    geo,
    deviceFingerprint,
    userAgent: req.headers.get('user-agent') || ''
  });
  const deviceIsKnown = Array.isArray(user.knownDevices)
    && user.knownDevices.some((device) => device.fingerprint === deviceFingerprint && device.trusted !== false);

  // A lock (from failed guesses anyone can make) only blocks unrecognized
  // devices, so the owner can still sign in with the right password from a
  // trusted device instead of being locked out by an attacker.
  if (user.isLocked() && !deviceIsKnown) {
    return NextResponse.json({ error: 'Account locked. Please reset your password or try later.', lockedUntil: user.lockUntil }, { status: 423 });
  }

  if (risk.requireMfa) {
    if (!mfaChallengeId || !mfaCode) {
      const challenge = createMfaChallenge(user, { reason: risk.geoShift ? 'geo_anomaly' : 'unrecognized_device' });
      await user.save();

      // Out-of-band only: the code must not land in the notification feed.
      await deliverSecret({
        userId: String(user._id),
        email: user.email,
        kind: 'mfa_code',
        secret: challenge.code,
        expiresAt: challenge.expiresAt
      });

      return NextResponse.json({
        mfaRequired: true,
        mfaChallengeId: challenge.challengeId,
        delivery: 'email',
        message: 'We sent a verification code to your email because this sign-in looks unusual.'
      });
    }

    // Per-account budget so rotating client addresses cannot extend guessing.
    const mfaRate = checkRateLimit({ req, name: 'auth-mfa-account', key: safeHash(String(user._id)), windowMs: 15 * 60 * 1000, max: 10 });
    if (!mfaRate.allowed) {
      return NextResponse.json({ error: 'Too many verification attempts. Try again later.' }, { status: 429 });
    }

    const mfaCheck = verifyMfaChallenge(user, mfaChallengeId, mfaCode);
    if (!mfaCheck.valid) {
      // Wrong codes count toward the lockout like wrong passwords. This also
      // persists a burned challenge after too many attempts.
      await recordLoginFailure(user);
      if (mfaCheck.reason === 'too_many_attempts') {
        return NextResponse.json({ error: 'Too many incorrect codes. Sign in again to get a new code.', reason: mfaCheck.reason }, { status: 401 });
      }
      return NextResponse.json({ mfaRequired: true, error: 'Invalid MFA code', reason: mfaCheck.reason }, { status: 401 });
    }
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  updateKnownDevice(user, {
    deviceFingerprint,
    ip,
    geo,
    userAgent: req.headers.get('user-agent') || '',
    deviceLabel: req.headers.get('sec-ch-ua-platform') || 'Browser'
  });
  await user.save();

  if (!deviceIsKnown) {
    await NotificationModel.create({
      recipient: user._id,
      type: 'system',
      title: 'New device sign-in detected',
      body: `We noticed a sign-in from a new device (${req.headers.get('sec-ch-ua-platform') || 'Browser'}).`,
      data: { ip, geo }
    });
  }

  return NextResponse.json({
    validEmail: true,
    validPassword: true,
    userId: user._id,
    user: sanitizeUser(user),
    token: issueSessionToken(user),
    risk
  });
}