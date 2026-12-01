BEGIN;
CREATE TABLE ont_sheet_sync_state (
 id integer PRIMARY KEY CHECK(id=1),
 created_by uuid REFERENCES profiles(id),
 sync_status text NOT NULL DEFAULT 'not_started',
 last_attempt_at timestamptz,
 last_success_at timestamptz,
 latest_error text,
 last_details jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO ont_sheet_sync_state(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
ALTER TABLE ont_sheet_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ont_sheet_sync_state FROM anon,authenticated;
COMMIT;
