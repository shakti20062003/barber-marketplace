'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api';
import { getToken } from '@/lib/auth-client';
import { formatHhmm, formatTime } from '@/lib/image';
import { loadRazorpayCheckout, openRazorpayCheckout } from '@/lib/razorpay';
import SlotPicker from '@/components/SlotPicker';
import AddressPicker from '@/components/AddressPicker';
import type { Address, BookingStatusResponse, BusinessDetail, HomeServiceQuote, PaymentsConfig } from '@/lib/types';

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const LATE_GRACE_MINUTES = 10;

export default function BookPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [business, setBusiness] = useState<BusinessDetail | null>(null);
  const [serviceId, setServiceId] = useState(searchParams.get('serviceId') ?? '');
  const [preferredStaffId, setPreferredStaffId] = useState(searchParams.get('staffId') ?? '');
  // Choosing a specific barber only makes sense for a home visit — at the
  // salon, whoever is actually free when the slot is confirmed takes it, so
  // two customers can never both be routed to the same named stylist from a
  // stale "who's free" snapshot. Deep links from a barber's profile
  // (`/barbers/[id]`) pass `homeVisit=1` alongside `staffId`.
  const [homeVisit, setHomeVisit] = useState(searchParams.get('homeVisit') === '1');
  const [address, setAddress] = useState<Address | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ staffId: string; start: string } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'PAY_NOW' | 'PAY_AT_SHOP'>('PAY_AT_SHOP');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    bookingId: string;
    otp?: string;
    start: string;
    amount: number;
    travelFee: number;
    serviceLocationType: 'IN_SALON' | 'HOME_SERVICE';
  } | null>(null);
  const [quote, setQuote] = useState<HomeServiceQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [razorpayKeyId, setRazorpayKeyId] = useState<string | null>(null);
  const [paymentPending, setPaymentPending] = useState(false);

  useEffect(() => {
    apiFetch<BusinessDetail>(`/businesses/${id}`)
      .then((b) => {
        setBusiness(b);
        if (!serviceId && b.services[0]) setServiceId(b.services[0].id);
      })
      .catch(() => setError('Could not load this salon.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    apiFetch<PaymentsConfig>('/payments/config')
      .then((c) => setRazorpayKeyId(c.keyId))
      .catch(() => setRazorpayKeyId(null));
  }, []);

  useEffect(() => {
    if (!homeVisit || !address) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing a stale quote when its inputs go away
      setQuote(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    setQuoteLoading(true);
    apiFetch<HomeServiceQuote>(`/businesses/${id}/home-service-quote?addressId=${address.id}`, { token })
      .then(setQuote)
      .catch(() => setQuote(null))
      .finally(() => setQuoteLoading(false));
  }, [id, homeVisit, address]);

  const service = business?.services.find((s) => s.id === serviceId);
  const homeServiceStaff = business?.staff.filter((s) => s.homeServiceCapable) ?? [];
  // A chosen stylist who doesn't do home visits can't stay selected once
  // Home visit is toggled on.
  const effectiveStaffId =
    homeVisit && preferredStaffId && !homeServiceStaff.some((s) => s.id === preferredStaffId) ? '' : preferredStaffId;

  async function confirmBooking() {
    const token = getToken();
    if (!token) {
      router.push(`/login?next=/salons/${id}/book?serviceId=${serviceId}`);
      return;
    }
    if (!selectedSlot) return;
    if (homeVisit && !address) {
      setError('Pick an address for the home visit first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<{
        booking: { id: string };
        otp?: string;
        payment: { amount: number; travelFee?: number; razorpayOrderId?: string | null; razorpayKeyId?: string | null };
      }>('/bookings', {
        method: 'POST',
        token,
        body: JSON.stringify({
          businessId: id,
          serviceId,
          // At the salon, never pin a specific stylist from a possibly-stale
          // availability snapshot — leave staffId unset so the backend picks
          // whoever is actually free the instant the booking is created.
          // Only a home visit (accountability: the customer needs to know
          // who's coming to their door) chooses a named barber.
          staffId: homeVisit ? selectedSlot.staffId : undefined,
          slotStart: selectedSlot.start,
          paymentMethod,
          serviceLocationType: homeVisit ? 'HOME_SERVICE' : 'IN_SALON',
          addressId: homeVisit ? address?.id : undefined,
        }),
      });

      const bookingId = result.booking.id;
      const finish = () =>
        setConfirmation({
          bookingId,
          otp: result.otp,
          start: selectedSlot.start,
          amount: result.payment.amount,
          travelFee: result.payment.travelFee ?? 0,
          serviceLocationType: homeVisit ? 'HOME_SERVICE' : 'IN_SALON',
        });

      if (paymentMethod === 'PAY_NOW' && result.payment.razorpayOrderId && result.payment.razorpayKeyId) {
        await loadRazorpayCheckout();
        openRazorpayCheckout({
          keyId: result.payment.razorpayKeyId,
          orderId: result.payment.razorpayOrderId,
          amountRupees: result.payment.amount,
          name: 'Trimly',
          description: `${business?.name ?? 'Salon'} booking`,
          onSuccess: async () => {
            // The webhook confirms the booking asynchronously — poll briefly
            // rather than assuming it's instant.
            for (let i = 0; i < 7; i++) {
              const status = await apiFetch<BookingStatusResponse>(`/bookings/${bookingId}/status`, { token });
              if (status.status === 'CONFIRMED') {
                finish();
                setLoading(false);
                return;
              }
              await wait(1500);
            }
            setPaymentPending(true);
            setLoading(false);
          },
          onDismiss: () => setLoading(false),
        });
        return;
      }

      finish();
      setLoading(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create booking. Try another slot.');
      setLoading(false);
    }
  }

  if (paymentPending) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-tint text-2xl">⏳</div>
        <h1 className="mt-4 text-xl font-bold">Payment received</h1>
        <p className="mt-2 text-sm text-muted">
          We&apos;re confirming your booking — this usually takes just a few seconds. Check My bookings shortly.
        </p>
        <button
          onClick={() => router.push('/account')}
          className="mt-6 w-full rounded-xl bg-brand py-3 font-semibold text-brand-foreground"
        >
          View my bookings
        </button>
      </div>
    );
  }

  if (confirmation) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-tint text-2xl">✓</div>
        <h1 className="mt-4 text-xl font-bold">Booking confirmed</h1>
        <p className="mt-1 text-sm text-muted">
          {business?.name} · {service?.name}
        </p>
        <p className="mt-1 font-semibold">
          {new Date(confirmation.start).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}{' '}
          at {formatTime(confirmation.start)}
        </p>

        {confirmation.otp && (
          <div className="mt-4 rounded-xl border border-border bg-surface p-5">
            <p className="text-sm text-muted">Show this code at the salon</p>
            <p className="mt-1 text-3xl font-bold tracking-widest text-brand">{confirmation.otp}</p>
            <p className="mt-1 text-xs text-muted">You can always find it again under My bookings.</p>
          </div>
        )}

        {confirmation.travelFee > 0 && service && (
          <div className="mt-4 space-y-1 rounded-xl border border-border bg-surface p-4 text-left text-sm">
            <div className="flex justify-between">
              <span>{service.name}</span>
              <span>₹{service.price}</span>
            </div>
            <div className="flex justify-between">
              <span>Travel fee</span>
              <span>₹{confirmation.travelFee}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-1 font-semibold">
              <span>Total</span>
              <span>₹{confirmation.amount}</span>
            </div>
          </div>
        )}

        {confirmation.serviceLocationType === 'IN_SALON' ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-left">
            <p className="font-semibold text-amber-900">⏰ Please reach on time for a hassle-free service</p>
            <p className="mt-1 text-sm text-amber-800">
              Your slot is held for {LATE_GRACE_MINUTES} minutes after the start time. After that the salon may give it
              to another customer.
            </p>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-accent/30 bg-accent-tint p-4 text-left">
            <p className="font-semibold text-accent">🏠 Your barber is on the way</p>
            <p className="mt-1 text-sm text-accent">They&apos;ll arrive at your address around the scheduled time.</p>
          </div>
        )}

        <button
          onClick={() => router.push('/account')}
          className="mt-6 w-full rounded-xl bg-brand py-3 font-semibold text-brand-foreground"
        >
          View my bookings
        </button>
        <button
          onClick={() => router.push('/')}
          className="mt-2 w-full rounded-xl border border-border py-3 font-medium hover:bg-brand-tint"
        >
          Back to home
        </button>
      </div>
    );
  }

  if (business && !business.claimed) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10 text-center">
        <h1 className="text-lg font-bold">This salon hasn&apos;t joined Trimly yet</h1>
        <p className="mt-2 text-sm text-muted">
          We found it on OpenStreetMap, but it can&apos;t be booked until the owner registers.
        </p>
        <Link
          href="/owner"
          className="mt-4 inline-block rounded-xl bg-brand px-5 py-3 font-semibold text-brand-foreground"
        >
          Register your salon
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-28">
      <h1 className="text-xl font-bold">Book {business?.name ?? '…'}</h1>
      {business && (
        <p className={`mt-0.5 text-sm ${business.openNow ? 'text-emerald-700' : 'text-muted'}`}>
          {business.openNow
            ? `Open now · until ${formatHhmm(business.todayHours!.close)}`
            : business.todayHours
              ? `Closed now · today ${formatHhmm(business.todayHours.open)}–${formatHhmm(business.todayHours.close)}`
              : 'Closed today'}
        </p>
      )}

      <label className="mt-5 block text-sm font-semibold">Service</label>
      <select
        value={serviceId}
        onChange={(e) => setServiceId(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-border bg-surface px-3 py-2.5"
      >
        {business?.services.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} — ₹{s.price} ({s.durationMinutes} min)
          </option>
        ))}
      </select>

      {business?.hasHomeService && (
        <div className="mt-5">
          <p className="mb-1.5 text-sm font-semibold">Where</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setHomeVisit(false)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                !homeVisit ? 'border-brand bg-brand-tint text-brand-dark' : 'border-border bg-surface'
              }`}
            >
              At the salon
            </button>
            <button
              onClick={() => setHomeVisit(true)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                homeVisit ? 'border-brand bg-brand-tint text-brand-dark' : 'border-border bg-surface'
              }`}
            >
              🏠 Home visit
            </button>
          </div>
          {!homeVisit && (
            <p className="mt-1.5 text-xs text-muted">Whichever stylist is free at that time will help you.</p>
          )}
        </div>
      )}

      {homeVisit && (
        <div className="mt-5">
          <p className="mb-1.5 text-sm font-semibold">Stylist</p>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <button
              onClick={() => setPreferredStaffId('')}
              className={`shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium ${
                !effectiveStaffId ? 'border-brand bg-brand text-brand-foreground' : 'border-border bg-surface'
              }`}
            >
              Any available
            </button>
            {homeServiceStaff.map((s) => (
              <button
                key={s.id}
                onClick={() => setPreferredStaffId(s.id)}
                className={`shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium ${
                  effectiveStaffId === s.id ? 'border-brand bg-brand text-brand-foreground' : 'border-border bg-surface'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {homeVisit && (
        <div className="mt-5">
          <p className="mb-1.5 text-sm font-semibold">Address</p>
          {getToken() ? (
            <AddressPicker token={getToken()!} selectedId={address?.id ?? null} onSelect={setAddress} />
          ) : (
            <p className="text-sm text-muted">
              <button onClick={() => router.push(`/login?next=/salons/${id}/book`)} className="underline">
                Log in
              </button>{' '}
              to pick a saved address.
            </p>
          )}
        </div>
      )}

      <div className="mt-5">
        <SlotPicker
          businessId={id}
          serviceId={serviceId}
          workingHours={business?.workingHours}
          selected={selectedSlot}
          onSelect={setSelectedSlot}
          preferredStaffId={homeVisit ? effectiveStaffId || undefined : undefined}
          homeService={homeVisit}
        />
      </div>

      <div className="mt-5">
        <p className="mb-1.5 text-sm font-semibold">Payment</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setPaymentMethod('PAY_AT_SHOP')}
            className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
              paymentMethod === 'PAY_AT_SHOP' ? 'border-brand bg-brand-tint text-brand-dark' : 'border-border bg-surface'
            }`}
          >
            {homeVisit ? 'Pay at home' : 'Pay at shop'}
          </button>
          {razorpayKeyId ? (
            <button
              onClick={() => setPaymentMethod('PAY_NOW')}
              className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                paymentMethod === 'PAY_NOW' ? 'border-brand bg-brand-tint text-brand-dark' : 'border-border bg-surface'
              }`}
            >
              Pay online
            </button>
          ) : (
            // Razorpay isn't configured yet (no test/live keys set) — disabled
            // until the founder adds them, same graceful-degradation pattern
            // as masked calling (Exotel) when its env vars are unset.
            <button
              disabled
              className="rounded-xl border border-border bg-surface px-3 py-2.5 text-sm font-medium text-muted opacity-60"
            >
              Pay online <span className="block text-[10px]">Coming soon</span>
            </button>
          )}
        </div>
      </div>

      {homeVisit && address && (
        <div className="mt-5 rounded-xl border border-border bg-surface p-4">
          <p className="mb-1.5 text-sm font-semibold">Fare</p>
          {quoteLoading && <p className="text-sm text-muted">Calculating fare…</p>}
          {!quoteLoading && quote && service && (
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span>{service.name}</span>
                <span>₹{service.price}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  Travel fee <span className="text-xs text-muted">({quote.distanceKm} km)</span>
                </span>
                <span>₹{quote.travelFee}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1 font-semibold">
                <span>Total</span>
                <span>₹{Number(service.price) + quote.travelFee}</span>
              </div>
            </div>
          )}
          {!quoteLoading && !quote && <p className="text-sm text-muted">Could not calculate the fare for this address.</p>}
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="pb-safe fixed inset-x-0 bottom-16 left-0 right-0 border-t border-border bg-surface/95 p-3 backdrop-blur sm:static sm:mt-6 sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto max-w-md">
          <button
            onClick={confirmBooking}
            disabled={!selectedSlot || loading || (homeVisit && !address)}
            className="w-full rounded-xl bg-brand py-3 font-semibold text-brand-foreground disabled:opacity-50"
          >
            {loading
              ? 'Confirming…'
              : selectedSlot
                ? `Confirm ${formatTime(selectedSlot.start)}${
                    service ? ` · ₹${homeVisit && quote ? Number(service.price) + quote.travelFee : service.price}` : ''
                  }`
                : 'Pick a time'}
          </button>
        </div>
      </div>
    </div>
  );
}
