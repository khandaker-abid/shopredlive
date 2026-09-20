// Next.js entry point for out-of-band secret delivery; see server/lib/secretDelivery.js.
import secretDelivery from '../../server/lib/secretDelivery';

export const { deliverSecret } = secretDelivery;
