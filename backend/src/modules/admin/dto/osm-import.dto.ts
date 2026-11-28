import { z } from 'zod';

export const osmImportSchema = z.object({
  cityId: z.string().uuid(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusKm: z.number().min(0.5).max(25).default(5),
});
export type OsmImportDto = z.infer<typeof osmImportSchema>;
