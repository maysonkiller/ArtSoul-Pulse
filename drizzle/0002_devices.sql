CREATE TABLE pulse_devices (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  type TEXT NOT NULL CHECK (type IN ('iphone','android','pc','tablet','browser')),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  last_seen INTEGER NOT NULL,
  UNIQUE (owner,token_hash)
);
--> statement-breakpoint
CREATE UNIQUE INDEX pulse_device_default ON pulse_devices(owner) WHERE is_default=1;
--> statement-breakpoint
ALTER TABLE pulse_tasks ADD COLUMN device_id TEXT;
--> statement-breakpoint
CREATE INDEX pulse_device_tasks ON pulse_tasks(owner,device_id,status,expires);
