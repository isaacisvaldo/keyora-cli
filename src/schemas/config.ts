import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { permittedVariable } from '../core/security/environment.js';
import { apiUrl, issuerUrl, secureUrl } from '../core/security/urls.js';

function accepted(value: string, validate: (input: string) => unknown) {
  try {
    validate(value);
    return true;
  } catch {
    return false;
  }
}

export const slug = z.string().regex(/^[a-z][a-z0-9-]{1,62}$/);
export const environmentName = z.string().regex(/^[A-Z][A-Z0-9_-]{0,62}$/);
export const providerName = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const profileName = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,62}$/)
  .refine((value) => !Object.hasOwn(Object.prototype, value));
export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
export const apiAddress = z
  .string()
  .max(2048)
  .refine((value) => accepted(value, apiUrl))
  .transform(apiUrl);
export const issuer = z
  .string()
  .max(512)
  .refine((value) => accepted(value, issuerUrl));
export const https = z
  .string()
  .max(4096)
  .refine((value) => accepted(value, secureUrl));
export const projectConfig = z.strictObject({
  version: z.literal(1),
  organization: slug,
  project: slug,
  environment: environmentName,
  apiUrl: apiAddress,
  variables: z
    .record(
      z.string().refine(permittedVariable),
      z
        .string()
        .max(32768)
        .refine((value) => !value.includes('\0')),
    )
    .optional(),
});
export const profile = z.strictObject({
  apiUrl: apiAddress,
  issuer: issuer.optional(),
  providerId: providerName.default('default'),
  caFile: z.string().min(1).max(4096).refine(isAbsolute).optional(),
  callbackUrl: https.optional(),
  deviceOrigins: z.array(https).max(10).default([]),
  workloadIssuer: issuer.optional(),
  workloadAudience: z.string().trim().min(1).max(500).optional(),
});
export const registry = z.strictObject({
  version: z.literal(1),
  active: profileName.optional(),
  profiles: z.record(profileName, profile),
});
export type Profile = z.infer<typeof profile>;
export type ProjectConfig = z.infer<typeof projectConfig>;
export type RegistryData = z.infer<typeof registry>;
