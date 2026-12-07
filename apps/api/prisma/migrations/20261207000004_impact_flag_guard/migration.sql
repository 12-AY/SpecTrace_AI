-- P1-2a: impact_flag integrity backstop (DR-001, P1 plan C-8).
-- Flags are never hard-deleted, a resolved flag is final, a flag's identity never changes,
-- and while it is open only the merge fields move: to_requirement_version (upwards) and changed_criteria.
-- The CHECK constraints flag_state, flag_note_required and flag_versions_ordered (migration 0002) still apply after this trigger.
CREATE OR REPLACE FUNCTION impact_flag_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: impact_flag delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF OLD.status = 'resolved' THEN
    RAISE EXCEPTION 'ST001: a resolved impact_flag is final' USING ERRCODE = 'ST001';
  END IF;
  IF NEW.project_id <> OLD.project_id
     OR NEW.test_case_id <> OLD.test_case_id
     OR NEW.test_case_version_id <> OLD.test_case_version_id
     OR NEW.requirement_id <> OLD.requirement_id
     OR NEW.from_requirement_version <> OLD.from_requirement_version
     OR NEW.created_at <> OLD.created_at
     OR NEW.to_requirement_version < OLD.to_requirement_version THEN
    RAISE EXCEPTION 'ST001: impact_flag identity is fixed and to_requirement_version only moves up' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS impact_flag_guard ON impact_flag;
CREATE TRIGGER impact_flag_guard BEFORE UPDATE OR DELETE ON impact_flag
  FOR EACH ROW EXECUTE FUNCTION impact_flag_guard();
