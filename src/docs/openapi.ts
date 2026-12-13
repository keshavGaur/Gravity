import { RESERVED_CLAIMS } from '../auth/auth.schema';
import { JWT_ALGORITHM } from '../auth/tokenService';
import { MODULES } from '../config/modules';
import {
  EVENT_TYPES,
  SOURCES,
  TENANT_SKU_STATUSES,
  TENANT_STATUSES,
  USER_STATUSES,
} from '../constants/enums';
import { MAX_EVENT_DETAILS_BYTES, MAX_FUTURE_SKEW_MS } from '../modules/events/events.schema';
import { ID_PATTERN } from '../modules/shared/schemas';
import { MAX_ARR } from '../modules/tenants/tenants.schema';

/**
 * OpenAPI 3.0 description of the API. Enums, limits and patterns are read from the same
 * constants the validators use, so the docs cannot drift from the actual rules.
 */
export type OpenApiDocument = Record<string, unknown> & { openapi: string; paths: object };

export interface OpenApiOptions {
  maxBatchSize: number;
  /** Document POST /auth/token (only when it is actually mounted). */
  tokenEndpointEnabled?: boolean;
  version?: string;
}

const id = (description: string, example: string) => ({
  type: 'string',
  minLength: 1,
  maxLength: 64,
  pattern: ID_PATTERN.source,
  description,
  example,
});

const text = (maxLength: number, description: string, example?: string) => ({
  type: 'string',
  minLength: 1,
  maxLength,
  description,
  ...(example === undefined ? {} : { example }),
});

const nullableText = (maxLength: number, description: string, example?: string) => ({
  ...text(maxLength, description, example),
  nullable: true,
});

const timestamps = {
  created_at: { type: 'string', format: 'date-time', readOnly: true },
  updated_at: { type: 'string', format: 'date-time', readOnly: true },
};

const idParam = (name: string, description: string, example: string) => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: id(description, example),
});

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

const commonErrors = {
  '400': errorResponse('Invalid path id or body (see `error.details`)'),
  '401': errorResponse('Missing or invalid `x-api-key`'),
  '413': errorResponse('Body larger than the configured limit'),
};

const jsonBody = (ref: string, example: unknown) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: ref }, example } },
});

const jsonOk = (ref: string) => ({
  '200': {
    description: 'Saved record',
    content: { 'application/json': { schema: { $ref: ref } } },
  },
});

export const EXAMPLE_EVENTS = [
  {
    module: 'recruit',
    submodule: 'candidate',
    source: 'web',
    event_type: 'click',
    screen: 'candidate_list',
    event_details: { button: 'shortlist', candidate_count: 3 },
    created_at: '2026-01-01T10:00:00+05:30',
  },
  {
    module: 'admin_portal',
    submodule: 'user_management',
    source: 'agent',
    agent_name: 'Jinie',
    event_type: 'input',
    subject: 'U2',
    event_details: { field: 'designation', old: 'Analyst', new: 'Senior Analyst' },
  },
];

export const EXAMPLE_TENANT = {
  tenant_name: 'Acme Corp',
  industry: 'Manufacturing',
  region: 'APAC',
  enabled_on: '2024-04-01',
  arr: 125000.5,
  status: 'active',
  csm: 'Priya Sharma',
};
export const EXAMPLE_SKU = { sku_name: 'Recruit', owner: 'Recruit Product Team' };
export const EXAMPLE_USER = {
  first_name: 'Asha',
  middle_name: null,
  last_name: 'Iyer',
  tenant_id: 'T1',
  status: 'active',
};
export const EXAMPLE_TENANT_SKU = { status: 'enabled' };
export const EXAMPLE_TOKEN_REQUEST = { user_id: 'U1', tenant_id: 'T1', role: 'employee' };

export function buildOpenApiDocument({
  maxBatchSize,
  tokenEndpointEnabled = false,
  version = '1.0.0',
}: OpenApiOptions): OpenApiDocument {
  const moduleNames = Object.keys(MODULES);

  return {
    openapi: '3.0.3',
    info: {
      title: 'EventsTracker API',
      version,
      description: [
        'Batch event ingestion plus master-data sync for tenants, SKUs and users.',
        '',
        '* **Events**: send up to the batch limit per call to keep the number of requests low.',
        '  Each event is validated on its own; valid events are stored even when others fail.',
        '* **Sync endpoints** are idempotent upserts: `PUT` creates the record or fully replaces it.',
        '  Optional fields that are omitted are stored as `null`.',
        '* **Authentication**: `/log-events` needs `Authorization: Bearer <JWT>`; the event `user_id` and',
        '  `tenant_id` are taken from the token. Sync endpoints need an admin `x-api-key`.',
      ].join('\n'),
    },
    tags: [
      { name: 'Events', description: 'Product analytics events' },
      ...(tokenEndpointEnabled
        ? [{ name: 'Auth', description: 'Test token issuing (not for production)' }]
        : []),
      { name: 'Tenants', description: 'Tenant master data' },
      { name: 'SKUs', description: 'SKU master data and tenant ↔ SKU mapping' },
      { name: 'Users', description: 'User master data' },
      { name: 'Health', description: 'Liveness / database check' },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: `${JWT_ALGORITHM}-signed JWT whose payload contains \`user_id\` and \`tenant_id\`.`,
        },
        AdminApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key',
          description: 'One of `ADMIN_API_KEYS` (used by the main product / sync jobs).',
        },
      },
      schemas: {
        Event: {
          type: 'object',
          additionalProperties: false,
          required: ['module', 'source', 'event_type'],
          description:
            '`user_id` and `tenant_id` come from the JWT; if an event still contains them they are ignored. Other unknown fields are rejected. `agent_name` is required when `source` is `agent` and not allowed otherwise.',
          properties: {
            module: {
              type: 'string',
              enum: moduleNames,
              description: 'Must be a known module (case-insensitive; stored in lower case).',
              example: 'recruit',
            },
            submodule: nullableText(100, 'Free text; not checked against the module.', 'candidate'),
            source: { type: 'string', enum: [...SOURCES], example: 'web' },
            agent_name: nullableText(100, 'Required when `source` is `agent`.', 'Jinie'),
            event_type: { type: 'string', enum: [...EVENT_TYPES], example: 'click' },
            subject: {
              ...id('User affected by the action, e.g. when an admin edits another user.', 'U2'),
              nullable: true,
            },
            screen: nullableText(255, 'Screen or page name.', 'candidate_list'),
            event_details: {
              type: 'object',
              nullable: true,
              additionalProperties: true,
              description: `Any JSON object, at most ${MAX_EVENT_DETAILS_BYTES} bytes when serialized. Defaults to \`{}\`.`,
              example: { button: 'shortlist' },
            },
            created_at: {
              type: 'string',
              format: 'date-time',
              nullable: true,
              description: `When the event happened. ISO-8601 with a timezone offset; stored in UTC. At most ${MAX_FUTURE_SKEW_MS / 60000} minutes in the future. Defaults to the time the server receives it.`,
              example: '2026-01-01T10:00:00+05:30',
            },
          },
        },
        ...(tokenEndpointEnabled
          ? {
              TokenRequest: {
                type: 'object',
                required: ['user_id', 'tenant_id'],
                additionalProperties: true,
                description: `The JWT payload. Extra claims are copied into the token; ${RESERVED_CLAIMS.map((c) => `\`${c}\``).join(', ')} are set by the server and may not be sent.`,
                properties: {
                  user_id: id('Becomes the user_id of every event sent with this token.', 'U1'),
                  tenant_id: id('Becomes the tenant_id of every event sent with this token.', 'T1'),
                },
              },
              TokenResponse: {
                type: 'object',
                required: ['token', 'token_type', 'expires_in'],
                properties: {
                  token: { type: 'string', description: 'Signed JWT' },
                  token_type: { type: 'string', enum: ['Bearer'] },
                  expires_in: {
                    type: 'integer',
                    description: 'Lifetime in seconds',
                    example: 3600,
                  },
                },
              },
            }
          : {}),
        FieldIssue: {
          type: 'object',
          required: ['field', 'message'],
          properties: {
            field: { type: 'string', example: 'module' },
            message: { type: 'string', example: 'unknown module "payroll_x"' },
          },
        },
        RejectedEvent: {
          type: 'object',
          required: ['index', 'issues'],
          properties: {
            index: {
              type: 'integer',
              minimum: 0,
              description: 'Position of the event in the request array.',
            },
            issues: { type: 'array', items: { $ref: '#/components/schemas/FieldIssue' } },
          },
        },
        LogEventsResult: {
          type: 'object',
          required: ['accepted', 'rejected', 'errors'],
          properties: {
            accepted: { type: 'integer', minimum: 0, description: 'Events stored.' },
            rejected: {
              type: 'integer',
              minimum: 0,
              description: 'Events that failed validation.',
            },
            errors: { type: 'array', items: { $ref: '#/components/schemas/RejectedEvent' } },
          },
        },
        ErrorResponse: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string', example: 'Invalid request body' },
                details: {
                  description:
                    'Validation issues (`FieldIssue[]`) or database constraint details, depending on `code`.',
                },
              },
            },
          },
        },
        TenantInput: {
          type: 'object',
          additionalProperties: false,
          required: ['tenant_name', 'status'],
          properties: {
            tenant_id: id('Optional; must match the URL if sent.', 'T1'),
            tenant_name: text(255, 'Tenant display name.', 'Acme Corp'),
            industry: nullableText(100, 'Industry.', 'Manufacturing'),
            region: nullableText(100, 'Region.', 'APAC'),
            enabled_on: {
              type: 'string',
              format: 'date',
              nullable: true,
              description: 'Date in `YYYY-MM-DD` format.',
              example: '2024-04-01',
            },
            arr: {
              type: 'number',
              nullable: true,
              minimum: 0,
              maximum: MAX_ARR,
              multipleOf: 0.01,
              description:
                'Annual recurring revenue, at most 2 decimals. Numeric strings are accepted.',
              example: 125000.5,
            },
            status: { type: 'string', enum: [...TENANT_STATUSES] },
            csm: nullableText(255, 'Customer success manager.', 'Priya Sharma'),
          },
        },
        Tenant: {
          allOf: [
            { $ref: '#/components/schemas/TenantInput' },
            { type: 'object', required: ['tenant_id'], properties: timestamps },
          ],
        },
        SkuInput: {
          type: 'object',
          additionalProperties: false,
          required: ['sku_name'],
          properties: {
            sku_id: id('Optional; must match the URL if sent.', 'SKU-RECRUIT'),
            sku_name: text(255, 'SKU name.', 'Recruit'),
            owner: nullableText(255, 'Owning team or person.', 'Recruit Product Team'),
          },
        },
        Sku: {
          allOf: [
            { $ref: '#/components/schemas/SkuInput' },
            { type: 'object', required: ['sku_id'], properties: timestamps },
          ],
        },
        UserInput: {
          type: 'object',
          additionalProperties: false,
          required: ['first_name', 'tenant_id', 'status'],
          properties: {
            user_id: id('Optional; must match the URL if sent.', 'U1'),
            first_name: text(100, 'First name.', 'Asha'),
            middle_name: nullableText(100, 'Middle name.'),
            last_name: nullableText(100, 'Last name.', 'Iyer'),
            tenant_id: id('Must be an existing tenant.', 'T1'),
            status: { type: 'string', enum: [...USER_STATUSES] },
          },
        },
        User: {
          allOf: [
            { $ref: '#/components/schemas/UserInput' },
            { type: 'object', required: ['user_id'], properties: timestamps },
          ],
        },
        TenantSkuInput: {
          type: 'object',
          additionalProperties: false,
          required: ['status'],
          properties: { status: { type: 'string', enum: [...TENANT_SKU_STATUSES] } },
        },
        TenantSku: {
          type: 'object',
          required: ['tenant_id', 'sku_id', 'status'],
          properties: {
            tenant_id: id('Tenant id.', 'T1'),
            sku_id: id('SKU id.', 'SKU-RECRUIT'),
            status: { type: 'string', enum: [...TENANT_SKU_STATUSES] },
            ...timestamps,
          },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Check the service and database',
          security: [],
          responses: {
            '200': {
              description: 'Database reachable',
              content: { 'application/json': { example: { status: 'ok' } } },
            },
            '503': {
              description: 'Database unreachable',
              content: { 'application/json': { example: { status: 'unavailable' } } },
            },
          },
        },
      },
      '/log-events': {
        post: {
          tags: ['Events'],
          summary: 'Log a batch of events',
          description: `Send 1–${maxBatchSize} events. Each is validated on its own; valid ones are stored in a single insert.`,
          security: [{ BearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  minItems: 1,
                  maxItems: maxBatchSize,
                  items: { $ref: '#/components/schemas/Event' },
                },
                example: EXAMPLE_EVENTS,
              },
            },
          },
          responses: {
            '201': {
              description: 'All events stored',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/LogEventsResult' },
                  example: { accepted: 2, rejected: 0, errors: [] },
                },
              },
            },
            '207': {
              description: 'Some events stored; the rest are listed in `errors` by array index',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/LogEventsResult' },
                  example: {
                    accepted: 1,
                    rejected: 1,
                    errors: [
                      {
                        index: 1,
                        issues: [
                          { field: 'agent_name', message: 'is required when source is "agent"' },
                        ],
                      },
                    ],
                  },
                },
              },
            },
            '400': {
              description:
                'No events stored: either every event failed (`LogEventsResult`) or the body is not a non-empty array within the batch limit (`ErrorResponse`)',
              content: {
                'application/json': {
                  schema: {
                    oneOf: [
                      { $ref: '#/components/schemas/LogEventsResult' },
                      { $ref: '#/components/schemas/ErrorResponse' },
                    ],
                  },
                },
              },
            },
            '401': errorResponse(
              'Missing, malformed, expired or invalid JWT, or one without `user_id` / `tenant_id`',
            ),
            '413': commonErrors['413'],
          },
        },
      },
      ...(tokenEndpointEnabled
        ? {
            '/auth/token': {
              post: {
                tags: ['Auth'],
                summary: 'Issue a test JWT (testing only)',
                description:
                  'Signs the payload in the body and returns a token for `/log-events`. Only available when `JWT_TOKEN_ENDPOINT_ENABLED=true`; keep it disabled in production.',
                security: [{ AdminApiKey: [] }],
                requestBody: jsonBody('#/components/schemas/TokenRequest', EXAMPLE_TOKEN_REQUEST),
                responses: {
                  '201': {
                    description: 'Token issued',
                    content: {
                      'application/json': {
                        schema: { $ref: '#/components/schemas/TokenResponse' },
                      },
                    },
                  },
                  '400': commonErrors['400'],
                  '401': commonErrors['401'],
                },
              },
            },
          }
        : {}),
      '/tenants/{tenantId}': {
        put: {
          tags: ['Tenants'],
          summary: 'Create or replace a tenant',
          security: [{ AdminApiKey: [] }],
          parameters: [idParam('tenantId', 'Tenant id', 'T1')],
          requestBody: jsonBody('#/components/schemas/TenantInput', EXAMPLE_TENANT),
          responses: { ...jsonOk('#/components/schemas/Tenant'), ...commonErrors },
        },
      },
      '/skus/{skuId}': {
        put: {
          tags: ['SKUs'],
          summary: 'Create or replace a SKU',
          security: [{ AdminApiKey: [] }],
          parameters: [idParam('skuId', 'SKU id', 'SKU-RECRUIT')],
          requestBody: jsonBody('#/components/schemas/SkuInput', EXAMPLE_SKU),
          responses: { ...jsonOk('#/components/schemas/Sku'), ...commonErrors },
        },
      },
      '/users/{userId}': {
        put: {
          tags: ['Users'],
          summary: 'Create or replace a user',
          security: [{ AdminApiKey: [] }],
          parameters: [idParam('userId', 'User id', 'U1')],
          requestBody: jsonBody('#/components/schemas/UserInput', EXAMPLE_USER),
          responses: {
            ...jsonOk('#/components/schemas/User'),
            ...commonErrors,
            '422': errorResponse('`tenant_id` does not exist (`REFERENCE_NOT_FOUND`)'),
          },
        },
      },
      '/tenants/{tenantId}/skus/{skuId}': {
        put: {
          tags: ['SKUs'],
          summary: 'Enable or disable a SKU for a tenant',
          security: [{ AdminApiKey: [] }],
          parameters: [
            idParam('tenantId', 'Tenant id', 'T1'),
            idParam('skuId', 'SKU id', 'SKU-RECRUIT'),
          ],
          requestBody: jsonBody('#/components/schemas/TenantSkuInput', EXAMPLE_TENANT_SKU),
          responses: {
            ...jsonOk('#/components/schemas/TenantSku'),
            ...commonErrors,
            '422': errorResponse('Tenant or SKU does not exist (`REFERENCE_NOT_FOUND`)'),
          },
        },
      },
    },
  };
}
