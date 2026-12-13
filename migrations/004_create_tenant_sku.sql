CREATE TABLE tenant_sku (
  tenant_id  varchar(64) NOT NULL REFERENCES tenants (tenant_id),
  sku_id     varchar(64) NOT NULL REFERENCES skus (sku_id),
  status     varchar(10) NOT NULL CHECK (status IN ('enabled', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sku_id)
);

CREATE INDEX idx_tenant_sku_sku_id ON tenant_sku (sku_id);
