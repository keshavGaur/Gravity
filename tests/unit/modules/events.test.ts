import request from 'supertest';
import {
  createEventsRepository,
  INSERT_EVENTS_SQL,
} from '../../../src/modules/events/events.repository';
import {
  eventSchema,
  MAX_EVENT_DETAILS_BYTES,
  MAX_FUTURE_SKEW_MS,
  withoutIdentityFields,
  type ValidEvent,
} from '../../../src/modules/events/events.schema';
import { createEventsService } from '../../../src/modules/events/events.service';
import { bearer, buildTestApp, fakeLogger, fakeQueryable, validEvent } from '../helpers';

const identity = { user_id: 'U1', tenant_id: 'T1' };

const issuesFor = (input: unknown) => {
  const result = eventSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('eventSchema', () => {
  it('parses a full event, normalizing module and converting created_at to UTC', () => {
    const parsed = eventSchema.parse(validEvent({ module: ' Recruit ', subject: 'U2' }));
    expect(parsed).toEqual({
      module: 'recruit',
      submodule: 'candidate',
      source: 'web',
      agent_name: null,
      event_type: 'click',
      subject: 'U2',
      screen: 'candidate_list',
      event_details: { button: 'shortlist' },
      created_at: new Date('2026-01-01T04:30:00.000Z'),
    });
  });

  it('fills defaults for optional fields (missing or null)', () => {
    const before = Date.now();
    const parsed = eventSchema.parse({
      module: 'leave',
      source: 'mobile',
      event_type: 'page_view',
      submodule: null,
      subject: null,
      screen: null,
      event_details: null,
      created_at: null,
    });
    expect(parsed).toMatchObject({
      submodule: null,
      subject: null,
      screen: null,
      event_details: {},
    });
    expect(parsed.created_at.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('accepts any submodule text (only module is checked)', () => {
    expect(issuesFor(validEvent({ submodule: 'brand_new_area' }))).toEqual([]);
  });

  it.each([
    [{ module: 'payroll_x' }, 'module: unknown module "payroll_x"'],
    [{ module: '' }, 'module: must not be empty'],
    [{ module: undefined }, 'module: is required'],
    [{ module: 'x'.repeat(101) }, 'module: must be at most 100 characters'],
    [{ submodule: 'x'.repeat(101) }, 'submodule: must be at most 100 characters'],
    [
      { source: 'desktop' },
      'source: must be one of: mobile, web, agent, admin_portal, work_life, recruit',
    ],
    [{ event_type: 'scroll' }, 'event_type: must be one of: page_view, click, input, error'],
    [{ subject: 'bad id' }, 'subject: may only contain letters, digits, "_", ".", ":" and "-"'],
    [{ subject: 'x'.repeat(65) }, 'subject: must be at most 64 characters'],
    [{ screen: 'x'.repeat(256) }, 'screen: must be at most 255 characters'],
    [{ event_details: [1, 2] }, 'event_details: must be a JSON object'],
    [{ event_details: 'text' }, 'event_details: must be a JSON object'],
    [
      { created_at: '2026-01-01T10:00:00' },
      'created_at: must be an ISO-8601 timestamp with a timezone',
    ],
    [{ created_at: 1700000000 }, 'created_at: must be a string'],
    [{ unexpected: true }, ": Unrecognized key(s) in object: 'unexpected'"],
  ])('rejects %p', (override, message) => {
    expect(issuesFor(validEvent(override))).toContain(message);
  });

  it('rejects oversized event_details', () => {
    const details = { blob: 'x'.repeat(MAX_EVENT_DETAILS_BYTES) };
    expect(issuesFor(validEvent({ event_details: details }))).toEqual([
      `event_details: must be at most ${MAX_EVENT_DETAILS_BYTES} bytes when serialized`,
    ]);
  });

  it('rejects timestamps beyond the allowed clock skew', () => {
    const future = new Date(Date.now() + MAX_FUTURE_SKEW_MS + 60_000).toISOString();
    const nearFuture = new Date(Date.now() + 60_000).toISOString();
    expect(issuesFor(validEvent({ created_at: future }))).toEqual([
      'created_at: must not be in the future',
    ]);
    expect(issuesFor(validEvent({ created_at: nearFuture }))).toEqual([]);
  });

  it('requires agent_name only for agent sources', () => {
    expect(issuesFor(validEvent({ source: 'agent' }))).toEqual([
      'agent_name: is required when source is "agent"',
    ]);
    expect(issuesFor(validEvent({ source: 'agent', agent_name: 'Jinie' }))).toEqual([]);
    expect(issuesFor(validEvent({ source: 'web', agent_name: 'Jinie' }))).toEqual([
      'agent_name: is only allowed when source is "agent"',
    ]);
  });

  it('rejects non-objects', () => {
    expect(issuesFor('event')).toEqual([': Expected object, received string']);
  });
});

describe('withoutIdentityFields', () => {
  it('drops user_id and tenant_id from objects without mutating the input', () => {
    const input = { module: 'recruit', user_id: 'X', tenant_id: 'Y' };
    expect(withoutIdentityFields(input)).toEqual({ module: 'recruit' });
    expect(input.user_id).toBe('X');
  });

  it.each([[null], ['text'], [[1]], [5]])('returns non-objects unchanged: %p', (value) => {
    expect(withoutIdentityFields(value)).toBe(value);
  });
});

describe('events repository', () => {
  const event: ValidEvent = { ...eventSchema.parse(validEvent()), ...identity };

  it('inserts all events with one UNNEST statement', async () => {
    const db = fakeQueryable([], 2);
    const second: ValidEvent = { ...event, user_id: 'U2', source: 'agent', agent_name: 'Jinie' };
    expect(await createEventsRepository(db).insertMany([event, second])).toBe(2);
    expect(db.query).toHaveBeenCalledWith(INSERT_EVENTS_SQL, [
      ['recruit', 'recruit'],
      ['candidate', 'candidate'],
      ['web', 'agent'],
      [null, 'Jinie'],
      ['click', 'click'],
      ['U1', 'U2'],
      ['T1', 'T1'],
      [null, null],
      ['candidate_list', 'candidate_list'],
      ['{"button":"shortlist"}', '{"button":"shortlist"}'],
      [event.created_at, event.created_at],
    ]);
  });

  it('skips the database for an empty batch and handles a null rowCount', async () => {
    const db = fakeQueryable();
    expect(await createEventsRepository(db).insertMany([])).toBe(0);
    expect(db.query).not.toHaveBeenCalled();
    db.query.mockResolvedValueOnce({ rows: [], rowCount: null });
    expect(await createEventsRepository(db).insertMany([event])).toBe(0);
  });
});

describe('events service', () => {
  const setup = () => {
    const repository = { insertMany: jest.fn(async (events: ValidEvent[]) => events.length) };
    const logger = fakeLogger();
    return {
      repository,
      logger,
      service: createEventsService({ repository, logger, maxBatchSize: 3 }),
    };
  };

  it('stores valid events with the token identity and reports invalid ones by index', async () => {
    const { service, repository, logger } = setup();
    const result = await service.logEvents(
      [
        validEvent(),
        validEvent({ module: 'nope' }),
        validEvent({ user_id: 'SPOOF', tenant_id: 'X' }),
      ],
      { user_id: 'U7', tenant_id: 'T7' },
    );
    expect(result).toEqual({
      accepted: 2,
      rejected: 1,
      errors: [{ index: 1, issues: [{ field: 'module', message: 'unknown module "nope"' }] }],
    });
    const stored = repository.insertMany.mock.calls[0][0];
    expect(stored.map((e) => [e.user_id, e.tenant_id])).toEqual([
      ['U7', 'T7'],
      ['U7', 'T7'],
    ]);
    expect(logger.info).toHaveBeenCalledWith('events batch processed', {
      'enduser.id': 'U7',
      'tenant.id': 'T7',
      'events.received': 3,
      'events.accepted': 2,
      'events.rejected': 1,
    });
  });

  it.each([
    [{}, 'Request body must be a JSON array of events'],
    [[], 'At least one event is required'],
    [[1, 2, 3, 4], 'A batch may contain at most 3 events (received 4)'],
  ])('rejects batch %p', async (batch, message) => {
    const { service, repository } = setup();
    await expect(service.logEvents(batch, identity)).rejects.toMatchObject({
      status: 400,
      message,
    });
    expect(repository.insertMany).not.toHaveBeenCalled();
  });
});

describe('POST /log-events', () => {
  const post = (app: Parameters<typeof request>[0], body: unknown, auth = bearer()) =>
    request(app)
      .post('/log-events')
      .set('authorization', auth)
      .send(body as object);

  it('returns 201 and passes the token identity to the service', async () => {
    const { app, services } = buildTestApp();
    services.events.logEvents.mockResolvedValue({ accepted: 2, rejected: 0, errors: [] });
    const res = await post(app, [validEvent(), validEvent()], bearer('U5', 'T5')).expect(201);
    expect(res.body).toEqual({ accepted: 2, rejected: 0, errors: [] });
    expect(services.events.logEvents).toHaveBeenCalledWith(
      [validEvent(), validEvent()],
      expect.objectContaining({ user_id: 'U5', tenant_id: 'T5' }),
    );
  });

  it('returns 207 for a partially valid batch', async () => {
    const { app, services } = buildTestApp();
    const errors = [{ index: 1, issues: [{ field: 'module', message: 'x' }] }];
    services.events.logEvents.mockResolvedValue({ accepted: 1, rejected: 1, errors });
    await post(app, [validEvent(), {}]).expect(207);
  });

  it('returns 400 when nothing could be stored', async () => {
    const { app, services } = buildTestApp();
    services.events.logEvents.mockResolvedValue({ accepted: 0, rejected: 1, errors: [] });
    await post(app, [{}]).expect(400);
  });

  it('requires a valid Bearer JWT', async () => {
    const { app, services } = buildTestApp();
    const missing = await request(app).post('/log-events').send([]).expect(401);
    expect(missing.body.error.message).toBe(
      'Missing or malformed Authorization header (expected "Bearer <token>")',
    );
    await request(app).post('/log-events').set('x-api-key', 'admin-key').send([]).expect(401);
    await post(app, [], 'Bearer not.a.jwt').expect(401);
    expect(services.events.logEvents).not.toHaveBeenCalled();
  });

  it('uses the real service end to end with a mocked repository', async () => {
    const { app, services } = buildTestApp();
    const insertMany = jest.fn(async (events: ValidEvent[]) => events.length);
    const real = createEventsService({
      repository: { insertMany },
      logger: fakeLogger(),
      maxBatchSize: 2,
    });
    services.events.logEvents.mockImplementation(real.logEvents);
    const res = await post(app, { not: 'an array' }).expect(400);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Request body must be a JSON array of events',
    });
    const partial = await post(app, [
      validEvent({ user_id: 'IGNORED' }),
      validEvent({ source: 'agent' }),
    ]).expect(207);
    expect(partial.body.errors[0]).toEqual({
      index: 1,
      issues: [{ field: 'agent_name', message: 'is required when source is "agent"' }],
    });
    expect(insertMany.mock.calls[0][0][0]).toMatchObject({ user_id: 'U1', tenant_id: 'T1' });
  });
});
