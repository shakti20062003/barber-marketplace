import { haversineDistanceKm } from './haversine.js';

/**
 * Server-authoritative home-visit fare calc — the same formula is used for
 * the customer-facing quote and the amount actually charged at booking
 * creation, so the two can never disagree.
 */
export function computeTravelFee(
  area: { travelFeeBase: number; travelFeePerKm: number },
  businessLat: number,
  businessLng: number,
  addressLat: number,
  addressLng: number,
) {
  const distanceKm = haversineDistanceKm(businessLat, businessLng, addressLat, addressLng);
  const travelFee = Math.round(area.travelFeeBase + area.travelFeePerKm * distanceKm);
  return { distanceKm: Math.round(distanceKm * 10) / 10, travelFee };
}
