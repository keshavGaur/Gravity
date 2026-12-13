import { z } from 'zod';
import { isKnownModule, normalizeModuleName } from '../../config/modules';
import { EVENT_TYPES, SOURCES } from '../../constants/enums';
import type { AuthIdentity } from '../../auth/auth.schema';
import { enumOf, idSchema, optionalText, requiredText } from '../shared/schemas';

export const MAX_EVENT_DETAILS_BYTES = 16 * 1024;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

const eventDetailsSchema = z
  .record(z.unknown(), { invalid_type_error: 'must be a JSON object' })
  .refine(
    (details) => Buffer.byteLength(JSON.stringify(details), 'utf8') <= MAX_EVENT_DETAILS_BYTES,
    `must be at most ${MAX_EVENT_DETAILS_BYTES} bytes when serialized`,
  );

const createdAtSchema = z
  .string({ invalid_type_error: 'must be a string' })
  .datetime({ offset: true, message: 'must be an ISO-8601 timestamp with a timezone' })
  .transform((value) => new Date(value))
  .refine((date) => date.getTime() <= Date.now() + MAX_FUTURE_SKEW_MS, 'must not be in the future');

export const eventSchema = z
  .object({
    module: requiredText(100)
      .transform(normalizeModuleName)
      .refine(isKnownModule, (value) => ({ message: `unknown module "${value}"` })),
    submodule: optionalText(100),
    source: enumOf(SOURCES),
    agent_name: optionalText(100),
    event_type: enumOf(EVENT_TYPES),
    subject: idSchema.nullish().transform((value) => value ?? null),
    screen: optionalText(255),
    event_details: eventDetailsSchema.nullish().transform((value) => value ?? {}),
    created_at: createdAtSchema.nullish().transform((value) => value ?? new Date()),
  })
  .strict()
  .superRefine((event, ctx) => {
    if (event.source === 'agent' && event.agent_name === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agent_name'],
        message: 'is required when source is "agent"',
      });
    }
    if (event.source !== 'agent' && event.agent_name !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agent_name'],
        message: 'is only allowed when source is "agent"',
      });
    }
  });

/** Fields that come from the caller's JWT, never from the request body. */
export const IDENTITY_FIELDS = ['user_id', 'tenant_id'] as const;

/** Drops identity fields a client may still send, so they are ignored rather than rejected. */
export function withoutIdentityFields(candidate: unknown): unknown {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return candidate;
  }
  const copy: Record<string, unknown> = { ...candidate };
  for (const field of IDENTITY_FIELDS) delete copy[field];
  return copy;
}

export type EventInput = z.input<typeof eventSchema>;
export type EventBody = z.output<typeof eventSchema>;
/** What gets stored: the validated body plus the identity from the token. */
export type ValidEvent = EventBody & AuthIdentity;
