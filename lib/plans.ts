// One place for what each plan includes, used both by the limits the app
// enforces and by the checkout page that describes them.

export const PLANS = {
  free: {
    name: "Free",
    taskLimit: 5, // active assignments at a time
    dailyQuickAdds: 20, // AI reads per day for "Just type it"
  },
  premium: {
    name: "Selfwind Premium",
    priceUsd: 15,
    interval: "month",
    taskLimit: Infinity,
    dailyQuickAdds: 100,
  },
} as const;

// Checkout turns on by itself once STRIPE_SECRET_KEY is set (see lib/billing.ts).

export const formatPrice = (usd: number) => `$${usd.toFixed(2)}`;
