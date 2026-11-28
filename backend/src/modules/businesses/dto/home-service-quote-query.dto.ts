import { z } from 'zod';

export const homeServiceQuoteQuerySchema = z.object({
  addressId: z.string().uuid(),
});
export type HomeServiceQuoteQueryDto = z.infer<typeof homeServiceQuoteQuerySchema>;
