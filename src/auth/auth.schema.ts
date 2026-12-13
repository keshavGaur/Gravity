import { z } from 'zod';
import { idSchema } from '../modules/shared/schemas';

/** Identity carried by every JWT: who is acting and in which tenant. */
export const identityClaimsSchema = z.object({ user_id: idSchema, tenant_id: idSchema });

export type AuthIdentity = z.output<typeof identityClaimsSchema>;

/** Claims the server sets itself when issuing a token; they may not be sent in the body. */
export const RESERVED_CLAIMS = ['exp', 'iat', 'nbf', 'iss', 'aud'] as const;

/** Body of POST /auth/token: the JWT payload (user_id, tenant_id and any extra claims). */
export const tokenRequestSchema = identityClaimsSchema
  .catchall(z.unknown())
  .superRefine((payload, ctx) => {
    for (const claim of RESERVED_CLAIMS) {
      if (claim in payload) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [claim],
          message: 'is set by the server and may not be provided',
        });
      }
    }
  });

export type TokenRequest = z.output<typeof tokenRequestSchema>;
