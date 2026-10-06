import { z } from 'zod';
export const preferencesSchema = z
  .object({
    theme: z.enum(['system', 'light', 'dark']),
    readingFont: z.enum(['sans', 'serif']),
    readingWidth: z.enum(['standard', 'wide']),
  })
  .strict();
export type Preferences = z.infer<typeof preferencesSchema>;
export type PreferencesPatch = Partial<Preferences>;
export const defaultPreferences: Preferences = { theme: 'system', readingFont: 'sans', readingWidth: 'standard' };
export const preferenceUpdateSchema = preferencesSchema
  .partial()
  .extend({ initializeOnly: z.boolean().optional() })
  .strict()
  .refine(
    value => value.theme !== undefined || value.readingFont !== undefined || value.readingWidth !== undefined,
    'At least one preference is required',
  );
