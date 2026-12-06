import { z } from 'zod';
import { variableName } from '../core/security/environment.js';
import { environmentName, https, slug, uuid } from './config.js';
export const opaqueToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const sessionTokens = z.strictObject({
  accessToken: opaqueToken,
  refreshToken: opaqueToken.optional(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().min(0).max(300),
});
export const storedSession = z.strictObject({
  accessToken: opaqueToken,
  refreshToken: opaqueToken,
  expiresAt: z.number().int().nonnegative(),
});
export const identity = z.strictObject({
  id: uuid,
  type: z.enum(['USER', 'MACHINE']),
  organizationId: uuid.optional(),
  sessionId: uuid,
  platformAdmin: z.boolean(),
});
const time = z.string().datetime({ offset: true });
const rowBase = z.object({
  id: uuid,
  revision: z.number().int().positive(),
  created_at: time,
  updated_at: time,
});
export const organizations = z
  .array(rowBase.extend({ slug, name: z.string().max(120), status: z.string() }))
  .max(100);
export const projects = z
  .array(
    rowBase.extend({
      slug,
      name: z.string().max(120),
      organization_id: uuid,
      deleted_at: time.nullable(),
    }),
  )
  .max(100);
export const environments = z
  .array(
    rowBase.extend({
      name: environmentName,
      organization_id: uuid,
      project_id: uuid,
      deleted_at: time.nullable(),
      configuration_version: z.number().int().positive(),
      secret_version_count: z.number().int().nonnegative(),
    }),
  )
  .max(100);
export const runtimeRequest = z.strictObject({
  organization: slug,
  project: slug,
  environment: environmentName,
});
export const runtimeResponse = z.strictObject({
  requestId: uuid,
  project: slug,
  environment: environmentName,
  configurationVersion: z.number().int().positive(),
  secrets: z.unknown().transform((value, context): Record<string, string> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      context.addIssue({ code: 'custom', message: 'Invalid secret map' });
      return z.NEVER;
    }
    const entries = Object.entries(value);
    if (
      entries.length > 1000 ||
      entries.some(
        ([name, item]) =>
          !variableName.test(name) ||
          typeof item !== 'string' ||
          item.includes('\0') ||
          Buffer.byteLength(item) > 32768,
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid secret entry' });
      return z.NEVER;
    }
    return Object.assign(Object.create(null), value);
  }),
});
export const pkceStart = z.strictObject({ authorizationUrl: https, ticket: opaqueToken, state: opaqueToken });
export const deviceStart = z.strictObject({
  ticket: opaqueToken,
  deviceCode: z.string().min(1).max(8192),
  userCode: z.string().regex(/^[A-Za-z0-9 ._-]{1,128}$/),
  verificationUri: https,
  verificationUriComplete: https.optional(),
  expiresIn: z.number().int().min(1).max(900),
  interval: z.number().int().min(1).max(900),
});
export const health = z.strictObject({ status: z.literal('live') });
export type RuntimeRequest = z.infer<typeof runtimeRequest>;
export type RuntimeResponse = z.infer<typeof runtimeResponse>;
export type Tokens = z.infer<typeof sessionTokens>;
export type StoredSession = z.infer<typeof storedSession>;
export type Identity = z.infer<typeof identity>;
