import { z } from 'zod';

export const membershipCheckoutSchema = z.object({
  tier: z.enum(['PRO', 'PREMIUM']),
});
export type MembershipCheckoutDto = z.infer<typeof membershipCheckoutSchema>;
