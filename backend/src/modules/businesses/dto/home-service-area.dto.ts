import { z } from 'zod';

// A salon may legitimately charge nothing for travel, so these are
// `.min(0)` rather than `.positive()` (unlike a service's price).
export const homeServiceAreaSchema = z.object({
  travelFeeBase: z.number().min(0),
  travelFeePerKm: z.number().min(0),
});
export type HomeServiceAreaDto = z.infer<typeof homeServiceAreaSchema>;
