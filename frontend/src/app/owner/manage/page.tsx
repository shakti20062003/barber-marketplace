'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';
import { getStoredUser, getToken } from '@/lib/auth-client';
import type { CurrentUser, OwnerBusinessDetail, Service, WorkingHours } from '@/lib/types';
import WorkingHoursEditor from '@/components/WorkingHoursEditor';
import { fileToResizedDataUrl, formatHhmm } from '@/lib/image';
import { coordsFromMapsLink, mapEmbedUrl } from '@/lib/location';

const CUTOFF_OPTIONS = [0, 15, 30, 45, 60, 90, 120];

function minusMinutes(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.max(0, h * 60 + m - mins);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function BookingHoursSection({
  business,
  busy,
  onSave,
}: {
  business: OwnerBusinessDetail;
  busy: boolean;
  onSave: (cutoff: number | null) => Promise<void>;
}) {
  const [mode, setMode] = useState<'finish' | 'cutoff'>(business.lastBookingCutoffMinutes == null ? 'finish' : 'cutoff');
  const [cutoff, setCutoff] = useState<number>(business.lastBookingCutoffMinutes ?? 30);
  const [saved, setSaved] = useState(false);

  // Preview against a real open day of this salon (first open day, Mon→Sun).
  const sample = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    .map((k) => business.workingHours?.[k])
    .find((d) => d && !d.closed);
  const sampleService = business.services[0];
  const dirty = (mode === 'finish' ? null : cutoff) !== business.lastBookingCutoffMinutes;

  return (
    <Section title="Last booking time">
      <p className="text-sm text-muted">How late in the day can customers book?</p>
      <label className={`flex gap-3 rounded-xl border p-3 text-sm ${mode === 'finish' ? 'border-brand bg-brand-tint/40' : 'border-border bg-surface'}`}>
        <input type="radio" checked={mode === 'finish'} onChange={() => setMode('finish')} className="mt-0.5 accent-[var(--brand)]" />
        <span>
          <span className="font-medium">Service must finish by closing time</span>{' '}
          <span className="text-xs text-muted">(recommended)</span>
          {sample && sampleService && (
            <span className="mt-0.5 block text-xs text-muted">
              e.g. open {formatHhmm(sample.open)}–{formatHhmm(sample.close)}: a {sampleService.durationMinutes}-min{' '}
              {sampleService.name} can start until{' '}
              {formatHhmm(minusMinutes(sample.close, sampleService.durationMinutes))}
            </span>
          )}
        </span>
      </label>
      <label className={`flex gap-3 rounded-xl border p-3 text-sm ${mode === 'cutoff' ? 'border-brand bg-brand-tint/40' : 'border-border bg-surface'}`}>
        <input type="radio" checked={mode === 'cutoff'} onChange={() => setMode('cutoff')} className="mt-0.5 accent-[var(--brand)]" />
        <span className="flex-1">
          <span className="font-medium">Accept bookings until</span>
          <select
            value={cutoff}
            onChange={(e) => {
              setMode('cutoff');
              setCutoff(Number(e.target.value));
            }}
            className="mx-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-sm"
          >
            {CUTOFF_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? 'closing time' : `${m} min before`}
              </option>
            ))}
          </select>
          {cutoff !== 0 && <span className="font-medium">closing</span>}
          {sample && (
            <span className="mt-0.5 block text-xs text-muted">
              e.g. closing {formatHhmm(sample.close)}: last booking starts at{' '}
              {formatHhmm(minusMinutes(sample.close, cutoff))}, for any service. Longer services may run past closing.
            </span>
          )}
        </span>
      </label>
      <button
        onClick={async () => {
          await onSave(mode === 'finish' ? null : cutoff);
          setSaved(true);
        }}
        disabled={busy || !dirty}
        className="w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-brand-foreground disabled:opacity-50"
      >
        {saved && !dirty ? 'Saved ✓' : 'Save'}
      </button>
    </Section>
  );
}

function HomeServiceSection({
  business,
  busy,
  onSave,
  onDisable,
}: {
  business: OwnerBusinessDetail;
  busy: boolean;
  onSave: (fields: { travelFeeBase: number; travelFeePerKm: number }) => Promise<void>;
  onDisable: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(business.homeServiceArea != null);
  const [travelFeeBase, setTravelFeeBase] = useState(String(business.homeServiceArea?.travelFeeBase ?? 0));
  const [travelFeePerKm, setTravelFeePerKm] = useState(String(business.homeServiceArea?.travelFeePerKm ?? 0));
  const [saved, setSaved] = useState(false);

  const dirty =
    enabled !== (business.homeServiceArea != null) ||
    (enabled &&
      (Number(travelFeeBase) !== (business.homeServiceArea?.travelFeeBase ?? 0) ||
        Number(travelFeePerKm) !== (business.homeServiceArea?.travelFeePerKm ?? 0)));

  return (
    <Section title="Home visits">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="accent-[var(--brand)]"
        />
        Offers home visits at customers&apos; homes
      </label>
      {enabled && (
        <>
          <p className="text-xs text-muted">
            Shown to customers as a fare before they confirm a home-visit booking, like a ride app. Then mark which
            staff below can do home visits (the checkbox on each staff row).
          </p>
          <div className="flex gap-3">
            <label className="flex-1 text-sm">
              Call-out fee (₹)
              <input
                type="text"
                inputMode="numeric"
                value={travelFeeBase}
                onChange={(e) => setTravelFeeBase(e.target.value.replace(/[^0-9]/g, ''))}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-1.5"
              />
            </label>
            <label className="flex-1 text-sm">
              Per-km fee (₹/km)
              <input
                type="text"
                inputMode="numeric"
                value={travelFeePerKm}
                onChange={(e) => setTravelFeePerKm(e.target.value.replace(/[^0-9]/g, ''))}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-1.5"
              />
            </label>
          </div>
        </>
      )}
      <button
        onClick={async () => {
          if (enabled) {
            await onSave({ travelFeeBase: Number(travelFeeBase) || 0, travelFeePerKm: Number(travelFeePerKm) || 0 });
          } else {
            await onDisable();
          }
          setSaved(true);
        }}
        disabled={busy || !dirty}
        className="w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-brand-foreground disabled:opacity-50"
      >
        {saved && !dirty ? 'Saved ✓' : 'Save'}
      </button>
    </Section>
  );
}

function ServiceRow({ service, onPhoto, busy }: { service: Service; onPhoto: (url: string | null) => void; busy: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3 p-3 text-sm">
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={busy}
        className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-dashed border-border bg-neutral-50 text-[10px] text-muted"
        aria-label={`Add photo for ${service.name}`}
      >
        {service.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={service.imageUrl} alt={service.name} className="h-full w-full object-cover" />
        ) : (
          <span>+ Photo</span>
        )}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setError(null);
          try {
            onPhoto(await fileToResizedDataUrl(file, 800));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read image');
          }
        }}
      />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{service.name}</p>
        <p className="text-muted">{service.durationMinutes} min</p>
        {service.imageUrl && (
          <button type="button" onClick={() => onPhoto(null)} className="text-xs text-muted underline">
            Remove photo
          </button>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
      <span className="font-semibold">₹{service.price}</span>
    </div>
  );
}

function StaffPhotoButton({
  staff,
  onPhoto,
  busy,
}: {
  staff: OwnerBusinessDetail['staff'][number];
  onPhoto: (url: string | null) => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="shrink-0">
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={busy}
        className="relative h-12 w-12 overflow-hidden rounded-full border border-dashed border-border bg-neutral-50 text-[9px] text-muted"
        aria-label={`Add photo for ${staff.name}`}
      >
        {staff.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={staff.photoUrl} alt={staff.name} className="h-full w-full object-cover" />
        ) : (
          <span>+ Photo</span>
        )}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setError(null);
          try {
            onPhoto(await fileToResizedDataUrl(file, 800));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read image');
          }
        }}
      />
      {error && <p className="mt-0.5 text-[10px] text-red-600">{error}</p>}
    </div>
  );
}

const STATUS_COPY: Record<OwnerBusinessDetail['verificationStatus'], { label: string; style: string; note: string }> = {
  PENDING: {
    label: 'Pending review',
    style: 'bg-amber-100 text-amber-700',
    note: "Customers won't see this salon until an admin verifies it. You can keep editing in the meantime.",
  },
  VERIFIED: {
    label: 'Live',
    style: 'bg-accent-tint text-accent',
    note: 'Your salon is visible to customers. New changes stay live immediately.',
  },
  REJECTED: {
    label: 'Rejected',
    style: 'bg-red-100 text-red-700',
    note: 'An admin rejected this listing. Update the details below and it will be queued for review again.',
  },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export default function OwnerManagePage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [business, setBusiness] = useState<OwnerBusinessDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [serviceForm, setServiceForm] = useState({ name: '', price: '', durationMinutes: '30' });
  const [staffForm, setStaffForm] = useState({
    name: '',
    experienceYears: '',
    specializations: '',
    languages: '',
    homeServiceCapable: false,
  });
  const [staffPhoneDrafts, setStaffPhoneDrafts] = useState<Record<string, string>>({});
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [confirmRemoveStaffId, setConfirmRemoveStaffId] = useState<string | null>(null);
  const [staffEditDraft, setStaffEditDraft] = useState({
    name: '',
    experienceYears: '',
    specializations: '',
    languages: '',
  });
  const [photoUrl, setPhotoUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  // Which action is in flight, so each button shows its own progress
  // (one shared boolean made "Save location" show "Uploading…" on the photo button).
  type BusyAction =
    | 'photos'
    | 'photoLink'
    | 'location'
    | 'hours'
    | 'cutoff'
    | 'service'
    | 'servicePhoto'
    | 'staff'
    | 'staffPhoto'
    | 'staffPhone'
    | 'staffEdit'
    | 'staffActive'
    | 'staffLinkSelf'
    | 'homeService';
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [location, setLocation] = useState<{ lat: string; lng: string; address: string }>({ lat: '', lng: '', address: '' });
  const [mapsLink, setMapsLink] = useState('');
  const [locationMsg, setLocationMsg] = useState<string | null>(null);

  function reload(businessId: string, tok: string) {
    apiFetch<OwnerBusinessDetail>(`/owner/businesses/${businessId}`, { token: tok })
      .then((b) => {
        setBusiness(b);
        setLocation({ lat: String(b.lat), lng: String(b.lng), address: b.address ?? '' });
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load your salon'));
  }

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
        if (list.length === 0) {
          router.push('/owner');
          return;
        }
        reload(list[0].id, tok);
      })
      .catch(() => setError('Could not load your salon'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addService() {
    if (!token || !business || !serviceForm.name || !serviceForm.price) return;
    setBusy('service');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/services`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          name: serviceForm.name,
          price: Number(serviceForm.price),
          durationMinutes: Number(serviceForm.durationMinutes),
        }),
      });
      setServiceForm({ name: '', price: '', durationMinutes: '30' });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add service');
    } finally {
      setBusy(null);
    }
  }

  async function addStaff() {
    if (!token || !business || !staffForm.name) return;
    setBusy('staff');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          name: staffForm.name,
          experienceYears: staffForm.experienceYears ? Number(staffForm.experienceYears) : undefined,
          specializations: staffForm.specializations
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          languages: staffForm.languages
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          homeServiceCapable: staffForm.homeServiceCapable,
        }),
      });
      setStaffForm({ name: '', experienceYears: '', specializations: '', languages: '', homeServiceCapable: false });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add staff member');
    } finally {
      setBusy(null);
    }
  }

  async function setStaffPhoto(staffId: string, photoUrl: string | null) {
    if (!token || !business) return;
    setBusy('staffPhoto');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ photoUrl }),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update photo');
    } finally {
      setBusy(null);
    }
  }

  async function toggleStaffHomeService(staffId: string, homeServiceCapable: boolean) {
    if (!token || !business) return;
    setBusy('staffPhoto');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ homeServiceCapable }),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update that setting');
    } finally {
      setBusy(null);
    }
  }

  function startEditingStaff(s: OwnerBusinessDetail['staff'][number]) {
    setEditingStaffId(s.id);
    setStaffEditDraft({
      name: s.name,
      experienceYears: s.experienceYears != null ? String(s.experienceYears) : '',
      specializations: (s.specializations ?? []).join(', '),
      languages: (s.languages ?? []).join(', '),
    });
  }

  async function saveStaffEdit(staffId: string) {
    if (!token || !business) return;
    if (!staffEditDraft.name.trim()) return;
    setBusy('staffEdit');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({
          name: staffEditDraft.name.trim(),
          experienceYears: staffEditDraft.experienceYears ? Number(staffEditDraft.experienceYears) : undefined,
          specializations: staffEditDraft.specializations
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          languages: staffEditDraft.languages
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setEditingStaffId(null);
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save those changes');
    } finally {
      setBusy(null);
    }
  }

  // Soft delete: a staff member with past bookings can't be hard-deleted
  // (their history must stay intact), so "remove" deactivates them instead —
  // they drop out of booking/search but the owner can reactivate any time.
  // Confirmed inline (not window.confirm — a native dialog blocks the whole
  // page on mobile and is a worse experience than an inline Yes/Cancel).
  async function toggleStaffActive(staffId: string, active: boolean) {
    if (!token || !business) return;
    setBusy('staffActive');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ active }),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update that staff member');
    } finally {
      setBusy(null);
    }
  }

  async function saveStaffPhone(staffId: string) {
    if (!token || !business) return;
    const phone = staffPhoneDrafts[staffId];
    if (!phone) return;
    setBusy('staffPhone');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ phone }),
      });
      // Clear the draft entirely (not to '') so the input falls back to
      // showing the newly-saved `s.phone` from the reloaded business data —
      // an empty-string draft would otherwise win over `s.phone` forever.
      setStaffPhoneDrafts((d) => {
        const next = { ...d };
        delete next[staffId];
        return next;
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save that phone number');
    } finally {
      setBusy(null);
    }
  }

  /** Solo-stylist case: owner links an unlinked staff row straight to their own account (no OTP). */
  async function linkStaffToSelf(staffId: string) {
    if (!token || !business) return;
    setBusy('staffLinkSelf');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/staff/${staffId}/link-self`, { method: 'POST', token });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not link that staff member to your account');
    } finally {
      setBusy(null);
    }
  }

  async function addPhoto() {
    if (!token || !business || !photoUrl.trim()) return;
    setBusy('photoLink');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/media`, {
        method: 'POST',
        token,
        body: JSON.stringify({ url: photoUrl.trim(), type: 'IMAGE' }),
      });
      setPhotoUrl('');
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add photo');
    } finally {
      setBusy(null);
    }
  }

  async function uploadPhotos(files: FileList | null) {
    if (!token || !business || !files || files.length === 0) return;
    setBusy('photos');
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, 10)) {
        const url = await fileToResizedDataUrl(file);
        await apiFetch(`/owner/businesses/${business.id}/media`, {
          method: 'POST',
          token,
          body: JSON.stringify({ url, type: 'IMAGE' }),
        });
      }
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not upload photo');
    } finally {
      setBusy(null);
    }
  }

  async function setServicePhoto(serviceId: string, imageUrl: string | null) {
    if (!token || !business) return;
    setBusy('servicePhoto');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/services/${serviceId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ imageUrl }),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update service photo');
    } finally {
      setBusy(null);
    }
  }

  function useCurrentLocation() {
    setLocationMsg(null);
    if (!navigator.geolocation) {
      setLocationMsg('Location is not available on this device.');
      return;
    }
    setLocationMsg('Finding your location… stand inside the salon for best accuracy.');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation((l) => ({ ...l, lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) }));
        setLocationMsg(`Got it (accurate to ~${Math.round(pos.coords.accuracy)} m). Check the map, then Save.`);
      },
      () => setLocationMsg('Could not get your location. Allow location access, or paste a Google Maps link instead.'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  function applyMapsLink() {
    const c = coordsFromMapsLink(mapsLink);
    if (!c) {
      setLocationMsg('Could not read a location from that link. Open the salon in Google Maps, tap Share, and paste the full link.');
      return;
    }
    setLocation((l) => ({ ...l, lat: c.lat.toFixed(6), lng: c.lng.toFixed(6) }));
    setLocationMsg('Location read from the link. Check the map, then Save.');
  }

  async function saveLocation() {
    if (!token || !business) return;
    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setLocationMsg('Set a location first.');
      return;
    }
    setBusy('location');
    try {
      await apiFetch(`/owner/businesses/${business.id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ lat, lng, address: location.address.trim() || undefined }),
      });
      setLocationMsg('Location saved. Customers will get directions to this exact spot.');
      reload(business.id, token);
    } catch (err) {
      setLocationMsg(err instanceof ApiError ? err.message : 'Could not save location');
    } finally {
      setBusy(null);
    }
  }

  async function saveHours(workingHours: WorkingHours): Promise<boolean> {
    if (!token || !business) return false;
    setBusy('hours');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ workingHours }),
      });
      reload(business.id, token);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save opening hours');
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveCutoff(lastBookingCutoffMinutes: number | null) {
    if (!token || !business) return;
    setBusy('cutoff');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ lastBookingCutoffMinutes }),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save setting');
    } finally {
      setBusy(null);
    }
  }

  async function saveHomeServiceArea(fields: { travelFeeBase: number; travelFeePerKm: number }) {
    if (!token || !business) return;
    setBusy('homeService');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/home-service-area`, {
        method: 'PUT',
        token,
        body: JSON.stringify(fields),
      });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save home visit settings');
    } finally {
      setBusy(null);
    }
  }

  async function disableHomeService() {
    if (!token || !business) return;
    setBusy('homeService');
    setError(null);
    try {
      await apiFetch(`/owner/businesses/${business.id}/home-service-area`, { method: 'DELETE', token });
      reload(business.id, token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not turn off home visits');
    } finally {
      setBusy(null);
    }
  }

  async function removePhoto(mediaId: string) {
    if (!token || !business) return;
    setBusy('photos');
    try {
      await apiFetch(`/owner/businesses/${business.id}/media/${mediaId}`, { method: 'DELETE', token });
      reload(business.id, token);
    } finally {
      setBusy(null);
    }
  }

  if (!business) {
    return <div className="p-6 text-sm text-muted">{error ?? 'Loading…'}</div>;
  }

  const status = STATUS_COPY[business.verificationStatus];

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 pb-24">
      <div className="flex items-center justify-between text-sm text-muted">
        <Link href="/owner" className="font-medium underline hover:text-foreground">
          ← Back to dashboard
        </Link>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{business.name}</h1>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${status.style}`}>{status.label}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{status.note}</p>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <Section title={`Salon photos (${business.media.length})`}>
        <div className="grid grid-cols-3 gap-2">
          {business.media.map((m) => (
            <div key={m.id} className="group relative aspect-square overflow-hidden rounded-lg bg-neutral-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.url} alt="" className="h-full w-full object-cover" />
              <button
                onClick={() => removePhoto(m.id)}
                disabled={busy === 'photos'}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-xs text-white"
                aria-label="Remove photo"
              >
                ✕
              </button>
            </div>
          ))}
          {business.media.length === 0 && <p className="col-span-3 text-sm text-muted">No photos yet.</p>}
        </div>
        <button
          onClick={() => photoInputRef.current?.click()}
          disabled={busy === 'photos'}
          className="w-full rounded-xl bg-brand py-3 text-sm font-semibold text-brand-foreground disabled:opacity-50"
        >
          {busy === 'photos' ? 'Uploading…' : '📷 Upload photos from your phone'}
        </button>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            uploadPhotos(e.target.files);
            e.target.value = '';
          }}
        />
        {showUrlInput ? (
          <div className="flex gap-2">
            <input
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="Photo URL (https://…)"
              className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
            />
            <button
              onClick={addPhoto}
              disabled={busy === 'photoLink' || !photoUrl.trim()}
              className="shrink-0 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              Add
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setShowUrlInput(true)} className="text-xs text-muted underline">
            Or add a photo by link
          </button>
        )}
      </Section>

      <Section title="Location">
        <p className="text-sm text-muted">
          Set the exact spot so customers get turn-by-turn directions to your door.
        </p>
        {location.lat && location.lng && (
          <iframe
            title="Salon location preview"
            src={mapEmbedUrl(Number(location.lat), Number(location.lng))}
            className="h-48 w-full rounded-xl border border-border"
            loading="lazy"
          />
        )}
        <button
          onClick={useCurrentLocation}
          className="w-full rounded-xl bg-accent-tint py-2.5 text-sm font-semibold text-accent"
        >
          📍 Use my current location
        </button>
        <div className="flex gap-2">
          <input
            value={mapsLink}
            onChange={(e) => setMapsLink(e.target.value)}
            placeholder="…or paste a Google Maps link"
            className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
          />
          <button
            onClick={applyMapsLink}
            disabled={!mapsLink.trim()}
            className="shrink-0 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            Use
          </button>
        </div>
        <input
          value={location.address}
          onChange={(e) => setLocation({ ...location, address: e.target.value })}
          placeholder="Address / landmark (e.g. Shop 4, Linking Road, near Bandra station)"
          className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
        />
        {locationMsg && <p className="text-sm text-muted">{locationMsg}</p>}
        <button
          onClick={saveLocation}
          disabled={busy === 'location'}
          className="w-full rounded-xl bg-brand py-2.5 text-sm font-semibold text-brand-foreground disabled:opacity-50"
        >
          {busy === 'location' ? 'Saving…' : 'Save location'}
        </button>
      </Section>

      <Section title="Opening hours">
        <WorkingHoursEditor initial={business.workingHours} saving={busy === 'hours'} onSave={saveHours} />
      </Section>

      <BookingHoursSection key={String(business.lastBookingCutoffMinutes)} business={business} busy={busy === 'cutoff'} onSave={saveCutoff} />

      <HomeServiceSection
        key={business.homeServiceArea ? `${business.homeServiceArea.travelFeeBase}-${business.homeServiceArea.travelFeePerKm}` : 'off'}
        business={business}
        busy={busy === 'homeService'}
        onSave={saveHomeServiceArea}
        onDisable={disableHomeService}
      />

      <Section title={`Services (${business.services.length})`}>
        <div className="divide-y divide-border rounded-xl border border-border bg-surface">
          {business.services.map((s) => (
            <ServiceRow key={s.id} service={s} busy={busy === 'servicePhoto'} onPhoto={(url) => setServicePhoto(s.id, url)} />
          ))}
          {business.services.length === 0 && <p className="p-3 text-sm text-muted">No services yet.</p>}
        </div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-2">
          <input
            value={serviceForm.name}
            onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
            placeholder="Service name"
            className="min-w-0 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"
          />
          <input
            value={serviceForm.price}
            onChange={(e) => setServiceForm({ ...serviceForm, price: e.target.value })}
            placeholder="₹ Price"
            inputMode="numeric"
            className="w-24 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"
          />
          <input
            value={serviceForm.durationMinutes}
            onChange={(e) => setServiceForm({ ...serviceForm, durationMinutes: e.target.value })}
            placeholder="Mins"
            inputMode="numeric"
            className="w-16 rounded-xl border border-border bg-surface px-3 py-2.5 text-sm"
          />
        </div>
        <button
          onClick={addService}
          disabled={busy === 'service' || !serviceForm.name || !serviceForm.price}
          className="w-full rounded-xl bg-brand-tint py-2.5 text-sm font-semibold text-brand-dark disabled:opacity-50"
        >
          Add service
        </button>
      </Section>

      <Section title={`Staff (${business.staff.length})`}>
        <div className="divide-y divide-border rounded-xl border border-border bg-surface">
          {business.staff.map((s) => (
            <div key={s.id} className={`space-y-2 p-3 text-sm ${!s.active ? 'opacity-50' : ''}`}>
              <div className="flex items-center gap-3">
                <StaffPhotoButton staff={s} busy={busy === 'staffPhoto'} onPhoto={(url) => setStaffPhoto(s.id, url)} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.name}</p>
                  {s.experienceYears != null && <p className="text-xs text-muted">{s.experienceYears} yrs</p>}
                  {(s.specializations.length > 0 || s.languages.length > 0) && (
                    <p className="truncate text-xs text-muted">
                      {[s.specializations.join(', '), s.languages.join(', ')].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                {!s.active && (
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-muted">
                    Removed
                  </span>
                )}
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    s.hasLogin ? 'bg-accent-tint text-accent' : 'bg-neutral-100 text-muted'
                  }`}
                >
                  {s.hasLogin ? '✓ Linked' : 'Not linked yet'}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    s.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {s.verified ? '✓ Verified' : 'Pending verification'}
                </span>
              </div>

              {!s.verified && (
                <Link
                  href={`/owner/manage/verify/${s.id}`}
                  className="block rounded-lg border border-amber-200 bg-amber-50 py-1.5 text-center text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Verify {s.name} — not bookable until verified
                </Link>
              )}

              {editingStaffId === s.id ? (
                <div className="space-y-2 rounded-lg border border-border bg-brand-tint/30 p-2">
                  <input
                    value={staffEditDraft.name}
                    onChange={(e) => setStaffEditDraft({ ...staffEditDraft, name: e.target.value })}
                    placeholder="Name"
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
                  />
                  <input
                    value={staffEditDraft.experienceYears}
                    onChange={(e) => setStaffEditDraft({ ...staffEditDraft, experienceYears: e.target.value })}
                    placeholder="Yrs exp."
                    inputMode="numeric"
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
                  />
                  <input
                    value={staffEditDraft.specializations}
                    onChange={(e) => setStaffEditDraft({ ...staffEditDraft, specializations: e.target.value })}
                    placeholder="Specializations, comma-separated"
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
                  />
                  <input
                    value={staffEditDraft.languages}
                    onChange={(e) => setStaffEditDraft({ ...staffEditDraft, languages: e.target.value })}
                    placeholder="Languages, comma-separated"
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => saveStaffEdit(s.id)}
                      disabled={busy === 'staffEdit' || !staffEditDraft.name.trim()}
                      className="flex-1 rounded-lg bg-brand py-1.5 text-xs font-semibold text-brand-foreground disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingStaffId(null)}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={s.homeServiceCapable ?? false}
                    onChange={(e) => toggleStaffHomeService(s.id, e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  Offers home visits
                </label>
              )}

              {!s.hasLogin && (
                <div className="flex gap-2">
                  <input
                    value={staffPhoneDrafts[s.id] ?? s.phone ?? ''}
                    onChange={(e) => setStaffPhoneDrafts((d) => ({ ...d, [s.id]: e.target.value }))}
                    placeholder="Phone, for barber login"
                    className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm"
                  />
                  <button
                    onClick={() => saveStaffPhone(s.id)}
                    disabled={busy === 'staffPhone' || !staffPhoneDrafts[s.id]}
                    className="shrink-0 rounded-lg bg-brand-tint px-3 py-1.5 text-xs font-semibold text-brand-dark disabled:opacity-50"
                  >
                    Save phone
                  </button>
                </div>
              )}
              {!s.hasLogin && (
                <button
                  onClick={() => linkStaffToSelf(s.id)}
                  disabled={busy === 'staffLinkSelf'}
                  className="w-full rounded-lg border border-border py-1.5 text-xs font-semibold hover:bg-brand-tint disabled:opacity-50"
                >
                  This is me — I&apos;m the one cutting hair, link to my own account
                </button>
              )}

              {editingStaffId !== s.id && confirmRemoveStaffId !== s.id && (
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => startEditingStaff(s)}
                    className="flex-1 rounded-lg border border-border py-1.5 text-xs font-semibold hover:bg-brand-tint"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => (s.active ? setConfirmRemoveStaffId(s.id) : toggleStaffActive(s.id, true))}
                    disabled={busy === 'staffActive'}
                    className="flex-1 rounded-lg border border-border py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {s.active ? 'Remove' : 'Restore'}
                  </button>
                </div>
              )}
              {confirmRemoveStaffId === s.id && (
                <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-2">
                  <p className="text-xs text-red-800">Remove {s.name} from your salon? You can add them back any time.</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setConfirmRemoveStaffId(null);
                        toggleStaffActive(s.id, false);
                      }}
                      disabled={busy === 'staffActive'}
                      className="flex-1 rounded-lg bg-red-600 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Yes, remove
                    </button>
                    <button
                      onClick={() => setConfirmRemoveStaffId(null)}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {business.staff.length === 0 && <p className="p-3 text-sm text-muted">No staff yet.</p>}
        </div>
        <div className="flex gap-2">
          <input
            value={staffForm.name}
            onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
            placeholder="Staff name"
            className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
          />
          <input
            value={staffForm.experienceYears}
            onChange={(e) => setStaffForm({ ...staffForm, experienceYears: e.target.value })}
            placeholder="Yrs exp."
            inputMode="numeric"
            className="w-24 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
          />
        </div>
        <input
          value={staffForm.specializations}
          onChange={(e) => setStaffForm({ ...staffForm, specializations: e.target.value })}
          placeholder="Specializations, comma-separated (Fades, Beard styling)"
          className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
        />
        <input
          value={staffForm.languages}
          onChange={(e) => setStaffForm({ ...staffForm, languages: e.target.value })}
          placeholder="Languages, comma-separated (Hindi, English)"
          className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm"
        />
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={staffForm.homeServiceCapable}
            onChange={(e) => setStaffForm({ ...staffForm, homeServiceCapable: e.target.checked })}
            className="accent-[var(--brand)]"
          />
          Offers home visits
        </label>
        <button
          onClick={addStaff}
          disabled={busy === 'staff' || !staffForm.name}
          className="w-full rounded-xl bg-brand-tint py-2.5 text-sm font-semibold text-brand-dark disabled:opacity-50"
        >
          Add staff member
        </button>
      </Section>
    </div>
  );
}
