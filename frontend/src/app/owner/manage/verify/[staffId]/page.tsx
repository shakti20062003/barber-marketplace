'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api';
import { getStoredUser, getToken } from '@/lib/auth-client';
import { fileToResizedDataUrl } from '@/lib/image';
import type { CurrentUser, OwnerBusinessDetail } from '@/lib/types';

export default function VerifyStaffPage() {
  const { staffId } = useParams<{ staffId: string }>();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [token, setToken] = useState<string | null>(null);
  const [business, setBusiness] = useState<OwnerBusinessDetail | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredUser<CurrentUser>();
    const tok = getToken();
    if (!tok || stored?.role !== 'OWNER') {
      router.push('/login');
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage read, unavailable during SSR
    setToken(tok);
    apiFetch<{ id: string }[]>('/owner/businesses', { token: tok })
      .then((list) => {
        const id = list[0]?.id;
        if (!id) return;
        return apiFetch<OwnerBusinessDetail>(`/owner/businesses/${id}`, { token: tok });
      })
      .then((b) => b && setBusiness(b))
      .catch(() => setError('Could not load your salon'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const staff = business?.staff.find((s) => s.id === staffId);

  async function handlePhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setPhotoUrl(await fileToResizedDataUrl(file, 1000));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that image');
    }
  }

  async function submit() {
    if (!token || !business || !photoUrl || !consentAccepted) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}/verify`, {
        method: 'POST',
        token,
        body: JSON.stringify({ photoUrl, consentAccepted: true }),
      });
      router.push('/owner/manage');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not verify this staff member');
    } finally {
      setBusy(false);
    }
  }

  if (!business || !staff) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-6">
        {error ? <p className="text-sm text-red-600">{error}</p> : <p className="text-sm text-muted">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24">
      <Link href="/owner/manage" className="text-sm text-muted underline">
        ← Back
      </Link>
      <h1 className="mt-2 text-xl font-bold">Verify {staff.name}</h1>
      <p className="mt-1 text-sm text-muted">
        {staff.name} won&apos;t be bookable by customers until you confirm who they are. Take or upload a photo of
        them, and confirm the statement below.
      </p>

      <div className="mt-5">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex h-40 w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-neutral-50 text-sm text-muted"
        >
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt={staff.name} className="h-full w-full object-cover" />
          ) : (
            'Tap to take or upload a photo'
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handlePhoto(file);
          }}
        />
      </div>

      <label className="mt-4 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={consentAccepted}
          onChange={(e) => setConsentAccepted(e.target.checked)}
          className="mt-0.5 accent-[var(--brand)]"
        />
        <span>
          I confirm that the person in this photo is <strong>{staff.name}</strong>, someone I personally know and who
          works at my salon, and that I took or selected this photo myself. I understand Trimly does not
          independently verify identities and relies on this confirmation.
        </span>
      </label>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <button
        onClick={submit}
        disabled={busy || !photoUrl || !consentAccepted}
        className="mt-5 w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-brand-foreground disabled:opacity-50"
      >
        {busy ? 'Verifying…' : 'Mark as verified'}
      </button>
    </div>
  );
}
