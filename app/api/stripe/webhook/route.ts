import type Stripe from "stripe";
import { applySubscription, stripe } from "@/lib/billing";
import { sql } from "@/lib/db";

// Stripe calls this when a subscription starts, changes, or ends. It is the
// source of truth for has_paid on Stripe customers. Configure the endpoint in
// Stripe (Developers -> Webhooks) for:
//   checkout.session.completed
//   customer.subscription.created / updated / deleted

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!secret || !process.env.STRIPE_SECRET_KEY) {
    return Response.json({ error: "Webhook not configured" }, { status: 503 });
  }
  if (!signature) return Response.json({ error: "Missing signature" }, { status: 400 });

  // Verify the event really came from Stripe. Needs the raw, unparsed body.
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        // Link the Stripe customer to the account straight away; the subscription
        // events below carry the status that grants or removes Premium.
        const session = event.data.object;
        const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
        const userId = session.client_reference_id;
        if (customerId && userId && /^\d+$/.test(userId)) {
          await sql()`UPDATE users SET stripe_customer_id = ${customerId} WHERE id = ${userId} AND (stripe_customer_id IS NULL OR stripe_customer_id = ${customerId})`;
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const matched = await applySubscription(event.data.object);
        if (!matched) console.warn(`stripe webhook: no account for subscription ${event.data.object.id}`);
        break;
      }
      default:
        break; // other events aren't needed
    }
  } catch (error) {
    console.error("stripe webhook: failed to handle", event.type, error);
    return Response.json({ error: "Handler failed" }, { status: 500 }); // Stripe will retry
  }

  return Response.json({ received: true });
}
