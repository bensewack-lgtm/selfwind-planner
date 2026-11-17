import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { applySubscription, grantsAccess, stripe, stripeConfigured } from "@/lib/billing";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Welcome to Premium · Selfwind Planner" };

/**
 * Where Stripe sends people after paying. The webhook is the source of truth,
 * but it can lag a few seconds, so this page also checks the session with
 * Stripe directly and applies the subscription right away.
 */
export default async function SuccessPage({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { session_id: sessionId } = await searchParams;

  let state: "active" | "processing" | "unknown" = user.hasPaid ? "active" : "unknown";

  if (!user.hasPaid && sessionId && /^cs_[A-Za-z0-9_]+$/.test(sessionId) && stripeConfigured()) {
    try {
      const session = await stripe().checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
      // Only trust a session that belongs to this account.
      if (session.client_reference_id === user.id && session.subscription && typeof session.subscription !== "string") {
        await applySubscription(session.subscription);
        state = grantsAccess(session.subscription.status) ? "active" : "processing";
      } else if (session.client_reference_id === user.id) {
        state = "processing";
      }
    } catch (error) {
      console.error("premium success: couldn't check session", error);
      state = "processing";
    }
  }

  return (
    <>
      <SiteHeader />
      <main className="wrap auth-page">
        <div className="auth-card success-card">
          {state === "active" ? (
            <>
              <div className="success-mark" aria-hidden="true">
                ✓
              </div>
              <h1>You&apos;re on Premium</h1>
              <p className="muted">
                Thanks for supporting Selfwind! Unlimited assignments and 100 “Just type it” reads a day are switched on.
                {sessionId && <> Stripe will email your receipt to {user.email}.</>}
              </p>
              <Link href="/planner" className="btn btn-primary btn-block">
                Go to your week
              </Link>
            </>
          ) : state === "processing" ? (
            <>
              <h1>Almost there</h1>
              <p className="muted">
                Stripe is still confirming your payment. This usually takes a few seconds. Refresh this page, or check back
                from your account page in a minute.
              </p>
              <Link href="/account" className="btn btn-ghost btn-block">
                Go to my account
              </Link>
            </>
          ) : (
            <>
              <h1>Nothing to confirm</h1>
              <p className="muted">We couldn&apos;t find a recent checkout for this account.</p>
              <Link href="/premium" className="btn btn-ghost btn-block">
                See Premium
              </Link>
            </>
          )}
        </div>
      </main>
    </>
  );
}
