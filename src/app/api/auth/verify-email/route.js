import { NextResponse } from 'next/server';
import crypto from 'crypto';
import connectMongo from '../../../../lib/mongodb';
import UserModel from '../../../../models/User';
import { checkRateLimit } from '../../../../lib/security';
import { getSession } from '../../../../lib/session';
import { hashVerificationToken, isSbuEmail, issueEmailVerification } from '../../../../lib/emailVerification';

export const runtime = 'nodejs';

// POST: (re)send a verification token to the signed-in user's Stony Brook email.
export async function POST(req) {
  const session = getSession(req);
  if (!session) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const rate = checkRateLimit({ req, name: 'email-verification-send', key: session.userId, windowMs: 60 * 60 * 1000, max: 5 });
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Too many verification emails. Try again later.' }, { status: 429 });
  }

  await connectMongo();
  const user = await UserModel.findById(session.userId);
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (user.isVerifiedStudent) return NextResponse.json({ success: true, isVerifiedStudent: true });
  if (!isSbuEmail(user.email)) {
    return NextResponse.json({ error: 'Only Stony Brook email addresses can be verified' }, { status: 400 });
  }

  await issueEmailVerification(user);
  await user.save();
  return NextResponse.json({ success: true, message: 'A verification code was sent to your email.' });
}

// PATCH { token }: redeem the token and grant the verified-student badge.
export async function PATCH(req) {
  const session = getSession(req);
  if (!session) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const rate = checkRateLimit({ req, name: 'email-verification-confirm', key: session.userId, windowMs: 60 * 60 * 1000, max: 10 });
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const token = String(body.token || '').trim();
  if (!token) return NextResponse.json({ error: 'Verification code is required' }, { status: 400 });

  await connectMongo();
  const user = await UserModel.findById(session.userId).select('+emailVerificationTokenHash +emailVerificationExpiresAt');
  const invalid = NextResponse.json({ error: 'Verification code is invalid or expired' }, { status: 400 });
  if (!user || !user.emailVerificationTokenHash || !user.emailVerificationExpiresAt) return invalid;
  if (user.emailVerificationExpiresAt.getTime() <= Date.now()) return invalid;

  const expected = Buffer.from(user.emailVerificationTokenHash);
  const actual = Buffer.from(hashVerificationToken(token));
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return invalid;

  user.isVerifiedStudent = isSbuEmail(user.email);
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await user.save();

  return NextResponse.json({ success: true, isVerifiedStudent: user.isVerifiedStudent });
}
