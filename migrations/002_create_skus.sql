CREATE TABLE skus (
  sku_id     varchar(64)  PRIMARY KEY,
  sku_name   varchar(255) NOT NULL,
  owner      varchar(255),
  created_at timestamptz  NOT NULL DEFAULT now(),
  updated_at timestamptz  NOT NULL DEFAULT now()
);
