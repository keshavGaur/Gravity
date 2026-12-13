import type { Queryable } from '../../db/pool';
import type { ValidEvent } from './events.schema';

export interface EventsRepository {
  /** Inserts all events in a single statement; returns the number of rows written. */
  insertMany(events: ValidEvent[]): Promise<number>;
}

export const INSERT_EVENTS_SQL = `
  INSERT INTO events (
    module, submodule, source, agent_name, event_type,
    user_id, tenant_id, subject, screen, event_details, created_at
  )
  SELECT * FROM UNNEST(
    $1::varchar[], $2::varchar[], $3::varchar[], $4::varchar[], $5::varchar[],
    $6::varchar[], $7::varchar[], $8::varchar[], $9::varchar[], $10::jsonb[], $11::timestamptz[]
  )`;

export function createEventsRepository(db: Queryable): EventsRepository {
  return {
    async insertMany(events) {
      if (events.length === 0) return 0;
      const column = <K extends keyof ValidEvent>(key: K) => events.map((event) => event[key]);
      const result = await db.query(INSERT_EVENTS_SQL, [
        column('module'),
        column('submodule'),
        column('source'),
        column('agent_name'),
        column('event_type'),
        column('user_id'),
        column('tenant_id'),
        column('subject'),
        column('screen'),
        events.map((event) => JSON.stringify(event.event_details)),
        column('created_at'),
      ]);
      return result.rowCount ?? 0;
    },
  };
}
