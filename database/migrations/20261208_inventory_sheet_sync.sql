BEGIN;
CREATE TABLE inventory_sheet_configurations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id),
 month date NOT NULL CHECK (extract(day FROM month)=1),
 spreadsheet_id text NOT NULL,
 sheet_url text NOT NULL,
 tab_name text NOT NULL,
 created_by uuid NOT NULL,
 version integer NOT NULL DEFAULT 1,
 attempt_id uuid,
 last_attempt_at timestamptz,
 last_success_at timestamptz,
 latest_error text,
 UNIQUE(project_id,month)
);
CREATE TABLE inventory_sheet_balances (
 material_id uuid NOT NULL REFERENCES inventory_materials(id),
 month date NOT NULL CHECK (extract(day FROM month)=1),
 opening numeric(18,4) CHECK (opening >= 0),
 received numeric(18,4) NOT NULL CHECK (received >= 0),
 faulty numeric(18,4) NOT NULL CHECK (faulty >= 0),
 actor_id uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(material_id,month)
);
ALTER TABLE inventory_sheet_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_sheet_balances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON inventory_sheet_configurations,inventory_sheet_balances FROM anon,authenticated;

-- A monthly opening is an absolute balance. Express each reset as a signed
-- adjustment so existing ledger reports and stock checks keep using daily deltas.
CREATE VIEW inventory_effective_entries AS
WITH movements AS (
 SELECT e.id,e.material_id,e.kind,e.quantity,e.entry_date,e.reference,e.actor_id,e.created_at,e.quantity AS reported_quantity
 FROM inventory_entries e
 WHERE e.kind<>'opening' OR NOT EXISTS (
  SELECT 1 FROM inventory_sheet_balances b
  WHERE b.material_id=e.material_id AND b.month<=e.entry_date AND b.opening IS NOT NULL
 )
 UNION ALL
 SELECT md5(b.material_id::text||b.month::text||v.kind)::uuid,b.material_id,v.kind,v.quantity,
        b.month,'Google Sheets inventory sync',b.actor_id,b.updated_at,v.quantity
 FROM inventory_sheet_balances b
 CROSS JOIN LATERAL (VALUES ('received',b.received),('faulty',b.faulty)) v(kind,quantity)
 WHERE v.quantity>0
), adjustments AS (
 SELECT b.*,b.opening-COALESCE((
  SELECT sum(CASE WHEN m.kind IN ('used','faulty') THEN -m.quantity ELSE m.quantity END)
  FROM movements m WHERE m.material_id=b.material_id AND m.entry_date<b.month
 ),0) AS correction
 FROM inventory_sheet_balances b WHERE b.opening IS NOT NULL
), resets AS (
 SELECT *,correction-lag(correction,1,0) OVER (PARTITION BY material_id ORDER BY month) AS delta
 FROM adjustments
)
SELECT * FROM movements
UNION ALL
SELECT md5(material_id::text||month::text||'opening')::uuid,material_id,'opening',delta,
       month,'Google Sheets opening balance',actor_id,updated_at,opening
FROM resets;
REVOKE ALL ON inventory_effective_entries FROM anon,authenticated;
COMMIT;
