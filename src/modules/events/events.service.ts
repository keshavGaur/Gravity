import type { AuthIdentity } from '../../auth/auth.schema';
import type { Logger } from '../../observability/logger';
import { ValidationError, type FieldIssue } from '../../utils/errors';
import { formatZodIssues } from '../../utils/zodIssues';
import type { EventsRepository } from './events.repository';
import { eventSchema, withoutIdentityFields, type ValidEvent } from './events.schema';

export interface RejectedEvent {
  index: number;
  issues: FieldIssue[];
}

export interface LogEventsResult {
  accepted: number;
  rejected: number;
  errors: RejectedEvent[];
}

export interface EventsService {
  /** `identity` comes from the verified JWT and is applied to every event in the batch. */
  logEvents(batch: unknown, identity: AuthIdentity): Promise<LogEventsResult>;
}

export interface EventsServiceDeps {
  repository: EventsRepository;
  logger: Logger;
  maxBatchSize: number;
}

function assertBatchShape(batch: unknown, maxBatchSize: number): asserts batch is unknown[] {
  if (!Array.isArray(batch)) {
    throw new ValidationError('Request body must be a JSON array of events');
  }
  if (batch.length === 0) {
    throw new ValidationError('At least one event is required');
  }
  if (batch.length > maxBatchSize) {
    throw new ValidationError(
      `A batch may contain at most ${maxBatchSize} events (received ${batch.length})`,
    );
  }
}

export function createEventsService({
  repository,
  logger,
  maxBatchSize,
}: EventsServiceDeps): EventsService {
  return {
    async logEvents(batch, identity) {
      assertBatchShape(batch, maxBatchSize);

      const valid: ValidEvent[] = [];
      const errors: RejectedEvent[] = [];
      batch.forEach((candidate, index) => {
        const result = eventSchema.safeParse(withoutIdentityFields(candidate));
        if (result.success) {
          valid.push({ ...result.data, user_id: identity.user_id, tenant_id: identity.tenant_id });
        }
        if (!result.success) errors.push({ index, issues: formatZodIssues(result.error) });
      });

      const accepted = await repository.insertMany(valid);
      logger.info('events batch processed', {
        'enduser.id': identity.user_id,
        'tenant.id': identity.tenant_id,
        'events.received': batch.length,
        'events.accepted': accepted,
        'events.rejected': errors.length,
      });
      return { accepted, rejected: errors.length, errors };
    },
  };
}
