"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clearStaleBilling, customerExists, getBilling, stripe, stripeConfigured } from "@/lib/billing";
import { sql } from "@/lib/db";
import { PLANS } from "@/lib/plans";
import { getCurrentUser } from "@/lib/session";

/** This site's own address, for Stripe to send people back to. */
async function siteOrigin(): Promise<string> {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Send the user to Stripe's hosted checkout for Premium. Card details are entered on Stripe, never here. */
export async function startCheckout() {
  const user = await getCurrentUser();
  if (!user) redirect("/signup");
  if (user.hasPaid) redirect("/premium");
  if (!stripeConfigured()) redirect("/premium?error=unavailable");

  const origin = await siteOrigin();
  const billing = await getBilling(user.id);

  // Reuse the Stripe customer if this account has had one, so their history stays together.
  // A customer saved while the site used test keys doesn't exist in live mode: start fresh.
  let customerId = billing.customerId;
  if (customerId && !(await customerExists(customerId))) {
    await clearStaleBilling(user.id);
    customerId = null;
  }
  if (!customerId) {
    const customer = await stripe().customers.create({ email: user.email, metadata: { userId: user.id } });
    customerId = customer.id;
    await sql()`UPDATE users SET stripe_customer_id = ${customerId} WHERE id = ${user.id}`;
  }

  const priceId = process.env.STRIPE_PRICE_ID;
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.id,
    line_items: [
      priceId
        ? { price: priceId, quantity: 1 }
        : {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: PLANS.premium.priceUsd * 100,
              recurring: { interval: PLANS.premium.interval },
              product_data: { name: PLANS.premium.name },
            },
          },
    ],
    // Lets the webhook find this account from any later subscription event.
    subscription_data: { metadata: { userId: user.id } },
    allow_promotion_codes: true,
    success_url: `${origin}/premium/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/premium?canceled=1`,
  });

  if (!session.url) redirect("/premium?error=checkout");
  redirect(session.url);
}

/** Stripe's billing portal: change card, see invoices, cancel. */
export async function openBillingPortal() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const billing = await getBilling(user.id);
  if (!billing.customerId || !stripeConfigured()) redirect("/account");
  if (!(await customerExists(billing.customerId))) {
    await clearStaleBilling(user.id); // left over from test mode: nothing to manage in live mode
    redirect("/account");
  }

  const portal = await stripe().billingPortal.sessions.create({
    customer: billing.customerId,
    return_url: `${await siteOrigin()}/account`,
  });
  redirect(portal.url);
}
