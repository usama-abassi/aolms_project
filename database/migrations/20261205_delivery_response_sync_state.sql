BEGIN;
CREATE TABLE delivery_response_sync_state (
 id integer PRIMARY KEY CHECK(id=1),
 sync_status text NOT NULL DEFAULT 'not_started',
 last_attempt_at timestamptz,
 last_success_at timestamptz,
 latest_error text,
 imported integer
);
INSERT INTO delivery_response_sync_state(id) VALUES(1);
ALTER TABLE delivery_response_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON delivery_response_sync_state FROM anon,authenticated;
COMMIT;
