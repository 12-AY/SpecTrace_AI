-- Guards ai_job (DR-001, P2 plan C-8): jobs are never deleted, a finished job is final, a job's identity is fixed,
-- and only the transitions the worker makes are legal. Inserts are not guarded, so the seed can load finished jobs.

CREATE OR REPLACE FUNCTION ai_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: ai_job delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'ST001: a finished ai_job is final' USING ERRCODE = 'ST001';
  END IF;
  IF NEW.project_id <> OLD.project_id OR NEW.requirement_id <> OLD.requirement_id
     OR NEW.target_requirement_version_id <> OLD.target_requirement_version_id
     OR NEW.requested_by_id <> OLD.requested_by_id OR NEW.type <> OLD.type
     OR NEW.requested_count IS DISTINCT FROM OLD.requested_count OR NEW.max_attempts <> OLD.max_attempts
     OR NEW.queued_at <> OLD.queued_at OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'ST001: ai_job identity is fixed' USING ERRCODE = 'ST001';
  END IF;
  IF NOT (
       (OLD.status = 'queued' AND NEW.status = 'processing' AND NEW.attempts = OLD.attempts + 1)
    OR (OLD.status = 'processing' AND NEW.status IN ('queued', 'completed', 'failed') AND NEW.attempts = OLD.attempts)
  ) THEN
    RAISE EXCEPTION 'ST001: illegal ai_job transition' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ai_job_guard ON ai_job;

-- Results stored before the shared result schemas existed (the earlier demo seed) are brought to the new shape here,
-- while the rows can still be updated.
UPDATE ai_job SET result = result || '{"droppedCodes": []}'
 WHERE type = 'analysis' AND status = 'completed' AND NOT (result ? 'droppedCodes');

UPDATE ai_job j
   SET result = jsonb_build_object('requested', j.requested_count, 'versionIds', d.version_ids, 'testCaseIds', d.test_case_ids,
                                   'droppedDrafts', 0, 'droppedCodes', '[]'::jsonb)
  FROM (SELECT ai_job_id, jsonb_agg(id ORDER BY created_at, id) AS version_ids, jsonb_agg(test_case_id ORDER BY created_at, id) AS test_case_ids
          FROM test_case_version WHERE ai_job_id IS NOT NULL GROUP BY ai_job_id) d
 WHERE j.id = d.ai_job_id AND j.type = 'generation' AND j.status = 'completed' AND NOT (j.result ? 'versionIds');

CREATE TRIGGER ai_job_guard BEFORE UPDATE OR DELETE ON ai_job FOR EACH ROW EXECUTE FUNCTION ai_job_guard();

ALTER TABLE "ai_job" DROP CONSTRAINT IF EXISTS ai_job_terminal_state;
ALTER TABLE "ai_job" ADD CONSTRAINT ai_job_terminal_state CHECK (
     (status IN ('queued', 'processing') AND finished_at IS NULL AND result IS NULL AND error_code IS NULL)
  OR (status = 'completed' AND finished_at IS NOT NULL AND result IS NOT NULL AND error_code IS NULL)
  OR (status = 'failed' AND finished_at IS NOT NULL AND error_code IS NOT NULL AND result IS NULL)
);
