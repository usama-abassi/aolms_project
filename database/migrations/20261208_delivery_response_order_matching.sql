BEGIN;
ALTER TABLE assurance_submissions
 ADD COLUMN delivery_sheet_import boolean NOT NULL DEFAULT false,
 ALTER COLUMN technician_id DROP NOT NULL,
 ADD CONSTRAINT assurance_submission_owner CHECK (technician_id IS NOT NULL OR delivery_sheet_import);

-- Adopt the latest previously imported response without removing historical submissions.
WITH existing AS (
 SELECT DISTINCT ON (s.ticket_id) s.id
 FROM assurance_submissions s
 JOIN assurance_tickets t ON t.id=s.ticket_id
 JOIN projects p ON p.id=t.project_id
 WHERE p.code='SERVICE_ASSURANCE' AND s.status='locked' AND s.submitted_at IS NOT NULL
 ORDER BY s.ticket_id,s.submitted_at DESC,s.id
)
UPDATE assurance_submissions SET delivery_sheet_import=true WHERE id IN (SELECT id FROM existing);

CREATE UNIQUE INDEX assurance_submission_delivery_sheet_ticket
 ON assurance_submissions(ticket_id) WHERE delivery_sheet_import;
COMMIT;
