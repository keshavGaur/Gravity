CREATE TABLE users (
  user_id     varchar(64)  PRIMARY KEY,
  first_name  varchar(100) NOT NULL,
  middle_name varchar(100),
  last_name   varchar(100),
  tenant_id   varchar(64)  NOT NULL REFERENCES tenants (tenant_id),
  status      varchar(10)  NOT NULL CHECK (status IN ('active', 'inactive')),
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_tenant_id ON users (tenant_id);
