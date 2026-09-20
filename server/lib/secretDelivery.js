// Out-of-band delivery for one-time secrets (password reset tokens, MFA codes,
// email verification tokens).
//
// Secrets must never be written to the Notification collection or returned in
// an HTTP response, because those are readable by more than the account owner.
//
// - With SIGNALHOUSE_API_KEY set, the secret is sent to the user's private
//   SignalHouse channel (secure_<userId>) through the existing messaging API.
// - Without it, outside production the secret is logged on the server console
//   only so local development flows still work.
// - Without it in production, nothing is sent and an error (without the
//   secret) is logged so operators notice the missing configuration.
//
// CommonJS so both Express and the Next routes can use it.

const SIGNALHOUSE_API_URL = process.env.SIGNALHOUSE_API_URL || 'https://devapi.signalhouse.io';

function describe(kind) {
    switch (kind) {
        case 'mfa_code': return 'sign-in verification code';
        case 'password_reset': return 'password reset token';
        case 'email_verification': return 'email verification token';
        default: return 'security code';
    }
}

async function sendViaSignalHouse({ userId, email, kind, secret, expiresAt }) {
    const apiKey = process.env.SIGNALHOUSE_API_KEY;
    const channelId = `secure_${userId}`;
    const response = await fetch(`${SIGNALHOUSE_API_URL}/channels/${channelId}/messages`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            senderId: 'shopredlive-security',
            recipientEmail: email,
            content: `Your ShopRedLive ${describe(kind)} is ${secret}.${expiresAt ? ` It expires at ${new Date(expiresAt).toISOString()}.` : ''}`,
            timestamp: new Date().toISOString()
        })
    });
    if (!response.ok) {
        throw new Error(`SignalHouse delivery failed: ${response.status}`);
    }
}

// Returns { delivered: boolean, channel: 'signalhouse' | 'dev-log' | 'none' }.
async function deliverSecret({ userId, email, kind, secret, expiresAt }) {
    if (process.env.SIGNALHOUSE_API_KEY) {
        try {
            await sendViaSignalHouse({ userId, email, kind, secret, expiresAt });
            return { delivered: true, channel: 'signalhouse' };
        } catch (error) {
            console.error(`[secret-delivery] ${describe(kind)} for user ${userId} could not be delivered: ${error.message}`);
            if (process.env.NODE_ENV === 'production') return { delivered: false, channel: 'none' };
        }
    }

    if (process.env.NODE_ENV !== 'production') {
        console.log(`[secret-delivery:dev] ${describe(kind)} for ${email || userId}: ${secret}`);
        return { delivered: true, channel: 'dev-log' };
    }

    console.error(`[secret-delivery] No delivery channel configured; ${describe(kind)} for user ${userId} was not sent. Set SIGNALHOUSE_API_KEY.`);
    return { delivered: false, channel: 'none' };
}

module.exports = { deliverSecret };
