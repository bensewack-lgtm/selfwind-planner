import "server-only";
import Stripe from "stripe";
import { sql } from "./db";

// Env vars (Vercel + .env.local):
//   STRIPE_SECRET_KEY       sk_test_... (test mode) or sk_live_...
//   STRIPE_WEBHOOK_SECRET   whsec_... from the webhook endpoint in Stripe
//   STRIPE_PRICE_ID         optional price_...; without it a $15/month price is sent inline

let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function stripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set.");
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}

/** Subscription states that keep Premium. past_due gets a grace period while Stripe retries the card. */
const ACCESS_STATUSES = new Set(["active", "trialing", "past_due"]);
export const grantsAccess = (status: string) => ACCESS_STATUSES.has(status);

export type SubscriptionFields = {
  userId: string | null; // from the subscription's metadata, set at checkout
  customerId: string;
  subscriptionId: string;
  status: string;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  hasPaid: boolean;
};

/** What a Stripe subscription means for the account. Pure, so it can be tested without Stripe. */
export function subscriptionFields(sub: Stripe.Subscription): SubscriptionFields {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  // Recent API versions keep the billing period on the subscription's items.
  const periodEnd = sub.items?.data?.[0]?.current_period_end ?? null;
  return {
    userId: sub.metadata?.userId && /^\d+$/.test(sub.metadata.userId) ? sub.metadata.userId : null,
    customerId,
    subscriptionId: sub.id,
    status: sub.status,
    periodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    hasPaid: grantsAccess(sub.status),
  };
}

/**
 * Store a subscription's state on its user and set has_paid to match.
 * Finds the user by the id in the subscription's metadata, else by Stripe customer.
 * An old subscription's events can't take Premium away from a newer active one.
 */
export async function applySubscription(sub: Stripe.Subscription): Promise<boolean> {
  const f = subscriptionFields(sub);
  const rows = await sql()`
    UPDATE users SET
      stripe_customer_id = ${f.customerId},
      stripe_subscription_id = ${f.subscriptionId},
      subscription_status = ${f.status},
      current_period_end = ${f.periodEnd ? f.periodEnd.toISOString() : null},
      cancel_at_period_end = ${f.cancelAtPeriodEnd},
      has_paid = ${f.hasPaid}
    WHERE (id::text = ${f.userId} OR (${f.userId}::text IS NULL AND stripe_customer_id = ${f.customerId}))
      AND (
        stripe_subscription_id IS NULL
        OR stripe_subscription_id = ${f.subscriptionId}
        OR ${f.hasPaid}
        OR subscription_status IS NULL
        OR subscription_status NOT IN ('active', 'trialing', 'past_due')
      )
    RETURNING id
  `;
  return rows.length > 0;
}

/**
 * Does this Stripe customer exist for the key in use? A customer made in test
 * mode doesn't exist in live mode (and vice versa), and customers can be deleted.
 */
export async function customerExists(customerId: string): Promise<boolean> {
  try {
    const customer = await stripe().customers.retrieve(customerId);
    return !("deleted" in customer && customer.deleted);
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") return false;
    throw error;
  }
}

/** Forget a Stripe customer/subscription that belongs to another mode, so checkout starts fresh. */
export async function clearStaleBilling(userId: string): Promise<void> {
  await sql()`
    UPDATE users SET stripe_customer_id = NULL, stripe_subscription_id = NULL, subscription_status = NULL,
      current_period_end = NULL, cancel_at_period_end = false
    WHERE id = ${userId}
  `;
}

export type Billing = {
  customerId: string | null;
  status: string | null;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

export async function getBilling(userId: string): Promise<Billing> {
  const [row] = await sql()`
    SELECT stripe_customer_id, subscription_status, current_period_end, cancel_at_period_end
    FROM users WHERE id = ${userId}
  `;
  return {
    customerId: row?.stripe_customer_id ?? null,
    status: row?.subscription_status ?? null,
    periodEnd: row?.current_period_end ? new Date(row.current_period_end) : null,
    cancelAtPeriodEnd: Boolean(row?.cancel_at_period_end),
  };
}
