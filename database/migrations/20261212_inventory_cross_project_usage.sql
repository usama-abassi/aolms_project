BEGIN;
ALTER TABLE inventory_entries ADD COLUMN used_by_project_id uuid REFERENCES projects(id);
ALTER TABLE inventory_entries ADD CONSTRAINT inventory_cross_project_usage_kind CHECK (used_by_project_id IS NULL OR kind='used');
COMMIT;
