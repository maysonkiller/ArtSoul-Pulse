CREATE TABLE pulse_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);
--> statement-breakpoint
CREATE INDEX pulse_user_expiry ON pulse_tasks(owner,expires);
--> statement-breakpoint
CREATE TABLE pulse_media (
  owner TEXT PRIMARY KEY NOT NULL,
  digest TEXT NOT NULL,
  jpeg TEXT NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
