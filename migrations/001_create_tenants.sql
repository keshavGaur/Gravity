CREATE TABLE tenants (
  tenant_id   varchar(64)  PRIMARY KEY,
  tenant_name varchar(255) NOT NULL,
  industry    varchar(100),
  region      varchar(100),
  enabled_on  date,
  arr         numeric(14, 2) CHECK (arr >= 0),
  status      varchar(10)  NOT NULL CHECK (status IN ('active', 'inactive')),
  csm         varchar(255),
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
