// Stripe integration — Stripe Connect with destination charges and a 10%
// application fee, so the platform owner's cut is taken automatically by
// Stripe on every seller sale. When STRIPE_SECRET_KEY is not configured the
// app runs in DEMO MODE: checkout is simulated and orders/splits are recorded
// in the ledger exactly as they would be live. No keys are ever hardcoded;
// they come from the environment (see .env.example).

const SECRET = process.env.STRIPE_SECRET_KEY || '';
const PUBLISHABLE = process.env.STRIPE_PUBLISHABLE_KEY || '';

const liveMode = Boolean(SECRET);
const stripe = liveMode ? require('stripe')(SECRET) : null;

const PLATFORM_FEE_RATE = 0.10; // the owner's 10%

function split(priceCents) {
  const fee = Math.round(priceCents * PLATFORM_FEE_RATE);
  return { feeCents: fee, sellerCents: priceCents - fee };
}

// Create (or reuse) a seller's Connect Express account and return an
// onboarding link URL. Live mode only.
async function createOnboardingLink(seller, baseUrl) {
  if (!liveMode) return null;
  let accountId = seller.stripe_account_id;
  if (!accountId) {
    const account = await stripe.accounts.create({
      type: 'express',
      email: seller.email,
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      metadata: { seller_id: String(seller.id) },
    });
    accountId = account.id;
  }
  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${baseUrl}/seller/connect/refresh`,
    return_url: `${baseUrl}/seller/connect/return`,
    type: 'account_onboarding',
  });
  return { accountId, url: link.url };
}

// Refresh a seller's Connect status from Stripe. Returns 'ready' when the
// account can accept charges and receive payouts, else 'pending'. Live only.
async function refreshConnectStatus(seller) {
  if (!liveMode || !seller.stripe_account_id) return seller.connect_status;
  const account = await stripe.accounts.retrieve(seller.stripe_account_id);
  return account.charges_enabled && account.payouts_enabled ? 'ready' : 'pending';
}

// Create a Checkout Session for a seller listing: a destination charge to
// the seller's connected account with the platform's 10% application fee.
async function createCheckoutSession({ listing, seller, order, baseUrl }) {
  const { feeCents } = split(listing.price_cents);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: { name: listing.title, description: `By ${listing.author} — ${listing.condition} condition` },
          unit_amount: listing.price_cents,
        },
        quantity: 1,
      },
    ],
    payment_intent_data: {
      application_fee_amount: feeCents,
      transfer_data: { destination: seller.stripe_account_id },
    },
    metadata: { order_id: String(order.id), listing_id: String(listing.id) },
    success_url: `${baseUrl}/checkout/success?order=${order.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/listings/${listing.id}?cancelled=1`,
  });
  return session;
}

async function retrieveSession(sessionId) {
  if (!liveMode) return null;
  return stripe.checkout.sessions.retrieve(sessionId);
}

module.exports = {
  liveMode,
  publishableKey: PUBLISHABLE,
  split,
  createOnboardingLink,
  refreshConnectStatus,
  createCheckoutSession,
  retrieveSession,
  PLATFORM_FEE_RATE,
};
