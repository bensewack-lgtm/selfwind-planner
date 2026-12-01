import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logout } from "@/app/actions/auth";
import { openBillingPortal } from "@/app/actions/billing";
import SiteHeader from "@/components/SiteHeader";
import { getBilling, stripeConfigured } from "@/lib/billing";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your account · Selfwind Planner" };

const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const billing = await getBilling(user.id);
  const hasSubscription = Boolean(billing.customerId && billing.status);

  // One line about the subscription, when there is one.
  let billingNote: string | null = null;
  const subscriptionLive = Boolean(billing.status && ["active", "trialing", "past_due"].includes(billing.status));
  if (user.lifetime) {
    billingNote =
      subscriptionLive && !billing.cancelAtPeriodEnd
        ? `Premium is yours for good. You also have a $15.00/month subscription${billing.periodEnd ? ` renewing on ${longDate(billing.periodEnd)}` : ""} that you no longer need: cancel it under Manage subscription.`
        : "Premium is yours for good. Nothing to pay.";
  } else if (billing.status === "past_due") billingNote = "Your last payment didn't go through. Update your card to keep Premium.";
  else if (billing.cancelAtPeriodEnd && billing.periodEnd) billingNote = `Canceled: Premium ends on ${longDate(billing.periodEnd)}.`;
  else if (user.hasPaid && billing.periodEnd && billing.status && ["active", "trialing"].includes(billing.status)) {
    billingNote = `$15.00/month · renews on ${longDate(billing.periodEnd)}.`;
  } else if (!user.hasPaid && billing.status === "canceled") billingNote = "Your Premium subscription has ended.";

  return (
    <>
      <SiteHeader />
      <main className="wrap auth-page">
        <div className="auth-card">
          <h1>Your account</h1>
          <dl className="account-details">
            <dt>Email</dt>
            <dd>{user.email}</dd>
            <dt>Plan</dt>
            <dd>
              {user.hasPaid ? (
                user.lifetime ? "Premium · lifetime" : "Premium"
              ) : (
                <>
                  Free ·{" "}
                  <Link href="/premium" className="upgrade-link">
                    Upgrade to Premium
                  </Link>
                </>
              )}
              {billingNote && <span className="billing-note">{billingNote}</span>}
            </dd>
          </dl>
          <div className="account-actions">
            <Link href="/planner" className="btn btn-primary">
              Open my planner
            </Link>
            {hasSubscription && stripeConfigured() && (
              <form action={openBillingPortal}>
                <button className="btn btn-ghost" type="submit">
                  Manage subscription
                </button>
              </form>
            )}
            <form action={logout}>
              <button className="btn btn-ghost" type="submit">
                Log out
              </button>
            </form>
          </div>
        </div>
      </main>
    </>
  );
}
