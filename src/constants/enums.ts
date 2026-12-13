/** Where an event originated. `agent` requires an accompanying `agent_name`. */
export const SOURCES = ['mobile', 'web', 'agent', 'admin_portal', 'work_life', 'recruit'] as const;
export type Source = (typeof SOURCES)[number];

/** Supported event types. Add new types here; the DB column has no CHECK constraint. */
export const EVENT_TYPES = ['page_view', 'click', 'input', 'error'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const TENANT_STATUSES = ['active', 'inactive'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const USER_STATUSES = ['active', 'inactive'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const TENANT_SKU_STATUSES = ['enabled', 'disabled'] as const;
export type TenantSkuStatus = (typeof TENANT_SKU_STATUSES)[number];
