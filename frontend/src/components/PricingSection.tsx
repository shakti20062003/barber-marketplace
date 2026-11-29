'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api';
import { getStoredUser, getToken } from '@/lib/auth-client';
import { loadRazorpayCheckout, openRazorpayCheckout } from '@/lib/razorpay';
import type { CurrentUser, MembershipCheckoutResult, MembershipInfo, MembershipTier, PaymentsConfig } from '@/lib/types';

type Audience = 'customer' | 'owner';

type Tier = {
  name: string;
  price: string;
  bullets: string[];
  cta: string;
  note: string;
  highlight?: boolean;
};

const CUSTOMER_TIERS: Tier[] = [
  {
    name: 'Plus',
    price: '₹0',
    bullets: ['Book instantly at verified salons', 'Save your favourite salons', 'Booking reminders'],
    cta: 'Get Plus',
    note: 'This is what every Trimly customer already gets today.',
  },
  {
    name: 'Pro',
    price: '₹99/mo',
    bullets: ['Everything in Plus', 'Priority slot holds', 'Early access to festival-season deals', 'One-tap rebooking'],
    cta: 'Get Pro',
    note: 'Launching soon — nothing is charged today.',
    highlight: true,
  },
  {
    name: 'Premium',
    price: '₹199/mo',
    bullets: ['Everything in Pro', 'Member-only pricing on select services', 'Dedicated support'],
    cta: 'Get Premium',
    note: 'Launching soon — nothing is charged today.',
  },
];

// Paid tiers only — Plus is free and never goes through checkout.
const PAID_TIER_BY_NAME: Record<string, MembershipTier> = { Pro: 'PRO', Premium: 'PREMIUM' };

const OWNER_TIERS: Tier[] = [
  {
    name: 'Free',
    price: '₹0',
    bullets: ['Listing & booking calendar', 'OTP check-in & no-show protection', 'Owner push alerts'],
    cta: 'Get started',
    note: 'Every salon on Trimly starts here — free, no catch.',
  },
  {
    name: 'Premium',
    price: '₹499–799/mo',
    bullets: ['Everything in Free', 'Busy-hours & repeat-customer analytics', 'Priority placement in search', 'More staff slots'],
    cta: 'Get started',
    note: "Launching soon — we're onboarding salons by hand right now. Contact us to join the waitlist.",
    highlight: true,
  },
  {
    name: 'Featured',
    price: '₹300–500/wk',
    bullets: ['A clearly labelled "Featured" boost slot', 'Separate from organic search ranking'],
    cta: 'Get started',
    note: "Launching soon — we're onboarding salons by hand right now. Contact us to join the waitlist.",
  },
];

/**
 * Shown per-role, not as a chooser: a customer only ever sees customer
 * pricing, a salon owner (or staff/admin) only ever sees salon pricing.
 * Logged-out visitors default to the customer view, since that's who
 * lands on the home page without an account yet.
 */
export default function PricingSection() {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience>('customer');
  const [clicked, setClicked] = useState<string | null>(null);
  const [razorpayKeyId, setRazorpayKeyId] = useState<string | null>(null);
  const [membershipsEnabled, setMembershipsEnabled] = useState(false);
  const [membership, setMembership] = useState<MembershipInfo | null>(null);
  const [checkoutBusyTier, setCheckoutBusyTier] = useState<string | null>(null);
  const [noteOverride, setNoteOverride] = useState<{ key: string; text: string } | null>(null);

  useEffect(() => {
    const user = getStoredUser<CurrentUser>();
    if (user?.role === 'OWNER' || user?.role === 'STAFF' || user?.role === 'ADMIN') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAudience('owner');
    }
    if (!user || user.role === 'CUSTOMER') {
      apiFetch<PaymentsConfig>('/payments/config')
        .then((c) => {
          setRazorpayKeyId(c.keyId);
          setMembershipsEnabled(c.membershipsEnabled);
        })
        .catch(() => setRazorpayKeyId(null));
      const token = getToken();
      if (token) {
        apiFetch<MembershipInfo | null>('/memberships/me', { token })
          .then(setMembership)
          .catch(() => setMembership(null));
      }
    }
  }, []);

  const tiers = audience === 'customer' ? CUSTOMER_TIERS : OWNER_TIERS;

  async function handleTierClick(tier: Tier) {
    const key = `${audience}-${tier.name}`;
    const paidTier = PAID_TIER_BY_NAME[tier.name];
    if (!paidTier) {
      // Plus (free) and every owner tier: just reveal the existing static note.
      setClicked(key);
      return;
    }

    const token = getToken();
    if (!token) {
      router.push('/login?next=/');
      return;
    }
    if (!razorpayKeyId || !membershipsEnabled) {
      setClicked(key);
      setNoteOverride({ key, text: 'Launching soon — nothing is charged today.' });
      return;
    }

    setClicked(key);
    setCheckoutBusyTier(tier.name);
    setNoteOverride(null);
    try {
      const result = await apiFetch<MembershipCheckoutResult>('/memberships/checkout', {
        method: 'POST',
        token,
        body: JSON.stringify({ tier: paidTier }),
      });
      await loadRazorpayCheckout();
      openRazorpayCheckout({
        keyId: result.razorpayKeyId ?? razorpayKeyId,
        orderId: result.razorpayOrderId,
        amountRupees: result.amount,
        name: 'Trimly',
        description: `${tier.name} membership`,
        onSuccess: async () => {
          for (let i = 0; i < 7; i++) {
            const current = await apiFetch<MembershipInfo | null>('/memberships/me', { token });
            if (current?.tier === paidTier) {
              setMembership(current);
              setCheckoutBusyTier(null);
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
          setNoteOverride({ key, text: 'Payment received — confirming your membership, check back shortly.' });
          setCheckoutBusyTier(null);
        },
        onDismiss: () => setCheckoutBusyTier(null),
      });
    } catch (err) {
      setNoteOverride({ key, text: err instanceof ApiError ? err.message : 'Could not start checkout. Try again.' });
      setCheckoutBusyTier(null);
    }
  }

  // Paused by founder decision (2026-11-29) for both audiences — not just
  // the checkout button, the whole section stays off the page until
  // MEMBERSHIPS_ENABLED=true is set in Render.
  if (!membershipsEnabled) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className="text-center">
        <h2 className="text-xl font-bold sm:text-2xl">
          {audience === 'customer' ? 'Simple pricing for you' : 'Simple pricing for your salon'}
        </h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted">
          {audience === 'customer'
            ? razorpayKeyId && membershipsEnabled
              ? 'Plus is free. Pro and Premium are real paid memberships.'
              : "A preview of what's coming — nothing is charged today."
            : 'Built for salons, with no cost to get started.'}
        </p>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {tiers.map((tier) => {
          const key = `${audience}-${tier.name}`;
          const paidTier = PAID_TIER_BY_NAME[tier.name];
          const isCurrentPlan = paidTier && membership?.tier === paidTier;
          const isBusy = checkoutBusyTier === tier.name;
          // Pro/Premium go through real Razorpay checkout once configured
          // AND enabled — paused for now (founder decision, 2026-11-29), so
          // the static "nothing is charged today" copy still applies.
          const note =
            paidTier && razorpayKeyId && membershipsEnabled ? 'Real checkout via Razorpay — this will charge you.' : tier.note;
          return (
            <div
              key={tier.name}
              className={`flex flex-col rounded-2xl border p-5 shadow-premium ${
                tier.highlight ? 'border-brand bg-gradient-to-br from-brand-tint to-accent-tint' : 'border-border bg-surface'
              }`}
            >
              <h3 className="text-base font-bold">{tier.name}</h3>
              <p className="mt-1 text-2xl font-extrabold">{tier.price}</p>
              <ul className="mt-3 flex-1 space-y-1.5 text-sm text-muted">
                {tier.bullets.map((b) => (
                  <li key={b} className="flex gap-1.5">
                    <span aria-hidden>✓</span>
                    {b}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={isCurrentPlan || isBusy}
                onClick={() => handleTierClick(tier)}
                className="mt-4 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground hover:bg-brand-dark disabled:opacity-60"
              >
                {isCurrentPlan ? 'Current plan' : isBusy ? 'Opening checkout…' : tier.cta}
              </button>
              {clicked === key && (
                <p className="mt-2 text-xs text-accent">{noteOverride?.key === key ? noteOverride.text : note}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
