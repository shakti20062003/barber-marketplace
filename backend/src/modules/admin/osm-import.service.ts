import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as http from 'node:http';
import * as https from 'node:https';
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

  /**
   * Node's global `fetch` (undici) was wrapping every network failure as a
   * bare `TypeError: fetch failed` with no `.cause` at all on Render, giving
   * no way to tell DNS failure from connection refusal from a timeout. Core
   * `http`/`https` report the raw `err.code` (ENOTFOUND, ECONNREFUSED,
   * ECONNRESET, ETIMEDOUT, ...) directly, so use that instead for this one
   * call — still no new dependency, just a different part of Node core.
   */
  private postOverpass(endpoint: string, body: string): Promise<{ elements?: OverpassElement[] }> {
    return new Promise((resolve, reject) => {
      let url: URL;
      try {
        url = new URL(endpoint);
      } catch {
        reject(new Error(`Invalid OVERPASS_API_URL: ${endpoint}`));
        return;
      }
      const client = url.protocol === 'http:' ? http : https;
      // Tracks how far the request got, so a timeout can say *where* it hung
      // instead of just "timed out" — DNS lookup, TCP connect, TLS handshake,
      // request sent/waiting for a reply, or receiving the body.
      let phase = 'starting';
      const t0 = Date.now();
      const elapsed = () => `${Date.now() - t0}ms`;

      const req = client.request(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain',
            'Content-Length': Buffer.byteLength(body),
            // Overpass's usage policy asks for an identifying User-Agent;
            // some mirrors also reject requests that don't send one.
            'User-Agent': 'Trimly/1.0 (barber-marketplace admin tool)',
          },
          // The free Overpass instance queues requests under load — a fully
          // connected request can sit waiting well past the query's own
          // internal [timeout:25] before a reply even starts arriving. Give
          // it real room rather than a tight client-side cutoff.
          timeout: 90_000,
        },
        (res) => {
          phase = `receiving response (HTTP ${res.statusCode})`;
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode == null || res.statusCode < 200 || res.statusCode >= 300) {
              reject(new Error(`Overpass returned HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
              return;
            }
            try {
              resolve(JSON.parse(text) as { elements?: OverpassElement[] });
            } catch {
              reject(new Error(`Overpass response was not valid JSON: ${text.slice(0, 300)}`));
            }
          });
        },
      );
      req.on('socket', (socket) => {
        phase = `resolving DNS / opening connection (${elapsed()} so far)`;
        socket.once('lookup', () => (phase = `DNS resolved, connecting (${elapsed()})`));
        socket.once('connect', () => (phase = `TCP connected, TLS handshake (${elapsed()})`));
        socket.once('secureConnect', () => (phase = `TLS done, request sent, waiting for reply (${elapsed()})`));
      });
      req.on('timeout', () => req.destroy(new Error(`Overpass request timed out after 90s — stuck at: ${phase}`)));
      req.on('error', (err: NodeJS.ErrnoException) => {
        reject(new Error(`${err.code ?? err.name ?? 'Error'} at [${phase}, ${elapsed()}]: ${err.message}`));
      });
      req.write(body);
      req.end();
    });
  }

  async importForCity(dto: OsmImportDto) {
    const box = boundingBox(dto.lat, dto.lng, dto.radiusKm);
    const query = `[out:json][timeout:25];(node["shop"="hairdresser"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});way["shop"="hairdresser"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});node["shop"="beauty"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng});way["shop"="beauty"](${box.minLat},${box.minLng},${box.maxLat},${box.maxLng}););out center tags;`;
    const endpoint = process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter';

    let json: { elements?: OverpassElement[] };
    try {
      json = await this.postOverpass(endpoint, query);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      this.logger.error(`OpenStreetMap import failed (${endpoint}): ${detail}`);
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
