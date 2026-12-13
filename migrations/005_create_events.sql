-- No foreign keys on purpose: ingestion must not fail when a tenant/user has not been synced yet.
-- No CHECK constraints on module/source/event_type: allowed values live in application code.
CREATE TABLE events (
  id            bigserial    PRIMARY KEY,
  module        varchar(100) NOT NULL,
  submodule     varchar(100),
  source        varchar(30)  NOT NULL,
  agent_name    varchar(100),
  event_type    varchar(50)  NOT NULL,
  user_id       varchar(64)  NOT NULL,
  tenant_id     varchar(64)  NOT NULL,
  subject       varchar(64),
  screen        varchar(255),
  event_details jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  received_at   timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_events_tenant_created_at     ON events (tenant_id, created_at);
CREATE INDEX idx_events_user_created_at       ON events (user_id, created_at);
CREATE INDEX idx_events_event_type_created_at ON events (event_type, created_at);
CREATE INDEX idx_events_subject               ON events (subject) WHERE subject IS NOT NULL;
