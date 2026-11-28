import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { boundingBox, haversineDistanceKm } from '../../common/geo/haversine.js';
import type { OsmImportDto } from './dto/osm-import.dto.js';

const SYSTEM_OWNER_EMAIL = 'unclaimed-listings@trimly.internal';

/** We don't know real hours for an OSM-sourced listing — closed every day
 * so the app never shows a false "Open now" (see CLAUDE.md "Known
 * limitations" for this feature; parsing OSM's `opening_hours` mini-
 * language is out of scope). */
const CLOSED_DAY = { open: '00:00', close: '00:00', closed: true, breaks: [] as { start: string; end: string }[] };
const ALL_DAYS_CLOSED = { mon: CLOSED_DAY, tue: CLOSED_DAY, wed: CLOSED_DAY, thu: CLOSED_DAY, fri: CLOSED_DAY, sat: CLOSED_DAY, sun: CLOSED_DAY };

/** A near-duplicate of an existing business — same spot, similar name — is
 * skipped rather than imported as a second, unclaimed card for a salon
 * that's already listed (claimed or not). */
const DUPLICATE_RADIUS_KM = 0.15;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Pulls salon/barber-shop listings from OpenStreetMap's free Overpass API
 * for an admin-chosen city + center point + radius, and stores them as
 * `claimed: false` Business rows so customers can see they exist before an
 * owner registers (see CLAUDE.md "Unclaimed OSM listings"). Deliberately
 * admin-triggered, not run live per customer search — Overpass is a shared
 * free public service and this avoids adding external latency/etiquette
 * concerns to the search hot path.
 */
@Injectable()
export class OsmImportService {
  private readonly logger = new Logger(OsmImportService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async systemOwnerId(): Promise<string> {
    const user = await this.prisma.user.upsert({
      where: { email: SYSTEM_OWNER_EMAIL },
      update: {},
      create: { role: 'OWNER', name: 'Unclaimed listing', email: SYSTEM_OWNER_EMAIL, authProvider: 'EMAIL' },
    });
    return user.id;
  }

  async importForCity(dto: OsmImportDto) {
    const box = boundingBox(dto.lat, dto.lng, dto.radiusKm);
    const query = `[out:json][timeout:25];(node["shop"="hairdresser"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});way["shop"="hairdresser"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});node["shop"="beauty"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});way["shop"="beauty"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng}););out center tags;`;

    let json: { elements?: OverpassElement[] };
    try {
      const res = await fetch(process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          // Overpass's usage policy asks for an identifying User-Agent; some
          // mirrors also reject requests that don't send one.
          'User-Agent': 'Trimly/1.0 (barber-marketplace admin tool)',
        },
        body: query,
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`Overpass returned ${res.status} ${res.statusText}: ${bodyText.slice(0, 300)}`);
      }
      json = (await res.json()) as { elements?: OverpassElement[] };
    } catch (err) {
      // Node/undici wraps the real network failure in `.cause` and leaves
      // `err.message` as the unhelpful literal "fetch failed" — walk the
      // chain so the admin sees e.g. "getaddrinfo ENOTFOUND overpass-api.de"
      // instead.
      const parts: string[] = [];
      let cur: unknown = err;
      for (let i = 0; i < 5 && cur instanceof Error; i++) {
        parts.push(cur.message);
        cur = (cur as { cause?: unknown }).cause;
      }
      const detail = parts.length > 0 ? parts.join(' <- ') : String(err);
      this.logger.error('OpenStreetMap import failed', err instanceof Error ? err.stack : err);
      // Admin-only route — safe to surface the real reason so a non-technical
      // founder can report it back without digging through server logs.
      throw new ServiceUnavailableException(`OpenStreetMap lookup failed: ${detail}`);
    }

    const elements = json.elements ?? [];
    const ownerUserId = await this.systemOwnerId();
    const existing = await this.prisma.business.findMany({
      where: {
        lat: { gte: box.minLat, lte: box.maxLat },
        lng: { gte: box.minLng, lte: box.maxLng },
      },
      select: { id: true, name: true, lat: true, lng: true, externalId: true },
    });

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const el of elements) {
      const name = el.tags?.name?.trim();
      const lat = el.type === 'node' ? el.lat : el.center?.lat;
      const lng = el.type === 'node' ? el.lon : el.center?.lon;
      if (!name || lat == null || lng == null) {
        skipped++;
        continue;
      }
      const externalId = `${el.type}/${el.id}`;

      const alreadyImported = existing.find((b) => b.externalId === externalId);
      if (alreadyImported) {
        await this.prisma.business.update({ where: { id: alreadyImported.id }, data: { name, lat, lng } });
        updated++;
        continue;
      }

      const lowerName = name.toLowerCase();
      const nearDuplicate = existing.some(
        (b) =>
          haversineDistanceKm(lat, lng, b.lat, b.lng) < DUPLICATE_RADIUS_KM &&
          (b.name.toLowerCase().includes(lowerName) || lowerName.includes(b.name.toLowerCase())),
      );
      if (nearDuplicate) {
        skipped++;
        continue;
      }

      await this.prisma.business.create({
        data: {
          ownerUserId,
          name,
          category: 'Unisex', // OSM tags don't reliably indicate gender focus.
          cityId: dto.cityId,
          lat,
          lng,
          address: el.tags?.['addr:full'] ?? null,
          workingHours: ALL_DAYS_CLOSED,
          verificationStatus: 'VERIFIED',
          claimed: false,
          source: 'OSM',
          externalId,
        },
      });
      created++;
    }

    return { found: elements.length, created, updated, skipped };
  }
}
