import { z } from 'zod';
import { normalizeIndianPhone } from '../../../common/validation/phone.js';
import { imageUrlSchema } from '../../../common/validation/image-url.js';

export const createStaffSchema = z.object({
  name: z.string().min(1).max(150),
  experienceYears: z.number().int().min(0).max(70).optional(),
  specializations: z.array(z.string()).default([]),
  languages: z.array(z.string()).default([]),
  photoUrl: z.string().url().optional(),
  homeServiceCapable: z.boolean().default(false),
});
export type CreateStaffDto = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = createStaffSchema.partial().extend({
  active: z.boolean().optional(),
  // Assigning a login number is a separate, deliberate action after the
  // staff profile already exists — not part of create.
  phone: z
    .string()
    .transform((v, ctx) => {
      const n = normalizeIndianPhone(v);
      if (!n) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid 10-digit mobile number' });
      return n ?? '';
    })
    .optional(),
});
export type UpdateStaffDto = z.infer<typeof updateStaffSchema>;

/**
 * Owner-confirmed identity before a barber is bookable at all: a photo of
 * the person taken/selected by the owner, plus an accepted consent/
 * attestation (stricter imageUrlSchema than `photoUrl` above — this photo
 * is evidentiary, not just a display picture).
 */
export const verifyStaffSchema = z.object({
  photoUrl: imageUrlSchema,
  consentAccepted: z.literal(true),
});
export type VerifyStaffDto = z.infer<typeof verifyStaffSchema>;

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/);

export const setStaffAvailabilitySchema = z.object({
  weekly: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: timeSchema,
        endTime: timeSchema,
      }),
    )
    .default([]),
});
export type SetStaffAvailabilityDto = z.infer<typeof setStaffAvailabilitySchema>;
