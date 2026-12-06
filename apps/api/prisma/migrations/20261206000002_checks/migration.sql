-- CHECK constraints (hand-written; Prisma neither diffs nor drops these).
-- Source: docs/PLATFORM_ERD.md sections 3 and 16. NULL-safe forms are used
-- on purpose: a CHECK that evaluates to NULL passes.

ALTER TABLE "users"
  ADD CONSTRAINT users_email_normalised CHECK (email = lower(btrim(email))),
  ADD CONSTRAINT users_display_name_len CHECK (char_length(display_name) BETWEEN 1 AND 100);

ALTER TABLE "project"
  ADD CONSTRAINT project_name_len CHECK (char_length(name) BETWEEN 1 AND 200),
  ADD CONSTRAINT project_archived_at CHECK ((status = 'archived') = (archived_at IS NOT NULL));

ALTER TABLE "membership"
  ADD CONSTRAINT membership_roles_len CHECK (cardinality(roles) BETWEEN 1 AND 4);

ALTER TABLE "requirement"
  ADD CONSTRAINT requirement_archived_at CHECK ((status = 'archived') = (archived_at IS NOT NULL)),
  ADD CONSTRAINT requirement_status_before_archive CHECK (
    ((status = 'archived') = (status_before_archive IS NOT NULL))
    AND (status_before_archive IS NULL OR status_before_archive <> 'archived')
  ),
  ADD CONSTRAINT requirement_version_counter CHECK (current_version_number >= 1),
  ADD CONSTRAINT requirement_criterion_counter CHECK (next_criterion_number >= 1),
  -- Backstop for packages/shared titleKey(). Deliberately weaker than a full
  -- mirror of the TS function: lower() and \s differ by locale, so we only
  -- assert the key is already normalised, not that it equals f(title).
  ADD CONSTRAINT requirement_title_key_normalised CHECK (
    title_key <> '' AND title_key = lower(title_key)
    AND title_key !~ E'[\\t\\n\\r\\f\\v]|  |^ | $'
  );

ALTER TABLE "acceptance_criterion"
  ADD CONSTRAINT criterion_number CHECK (number >= 1),
  ADD CONSTRAINT criterion_code_format CHECK (
    code = 'AC-' || lpad(number::text, greatest(2, length(number::text)), '0')
  ),
  ADD CONSTRAINT criterion_text_len CHECK (char_length(text) >= 1);

ALTER TABLE "test_case"
  ADD CONSTRAINT test_case_archived_at CHECK ((lifecycle = 'archived') = (archived_at IS NOT NULL)),
  ADD CONSTRAINT test_case_version_counter CHECK (current_version_number >= 1);

ALTER TABLE "test_case_version"
  ADD CONSTRAINT tcv_version_number CHECK (version_number >= 1),
  ADD CONSTRAINT tcv_ai_job CHECK ((source = 'ai') = (ai_job_id IS NOT NULL));

ALTER TABLE "review"
  ADD CONSTRAINT review_feedback_on_reject CHECK (
    decision = 'approved' OR (feedback IS NOT NULL AND length(btrim(feedback)) > 0)
  );

ALTER TABLE "impact_flag"
  ADD CONSTRAINT flag_versions_ordered CHECK (to_requirement_version > from_requirement_version),
  ADD CONSTRAINT flag_note_required CHECK (
    decision IS NULL OR decision = 'still_valid' OR (note IS NOT NULL AND length(btrim(note)) > 0)
  ),
  ADD CONSTRAINT flag_open_marker CHECK (open_marker),
  ADD CONSTRAINT flag_state CHECK (
    (status = 'open' AND open_marker IS TRUE AND decision IS NULL
       AND resolved_by_id IS NULL AND resolved_at IS NULL)
    OR
    (status = 'resolved' AND open_marker IS NULL AND decision IS NOT NULL
       AND resolved_by_id IS NOT NULL AND resolved_at IS NOT NULL)
  );

ALTER TABLE "ai_job"
  ADD CONSTRAINT ai_job_requested_count CHECK (
    CASE WHEN type = 'generation'
         THEN (requested_count IS NOT NULL AND requested_count BETWEEN 1 AND 10)
         ELSE requested_count IS NULL END
  ),
  ADD CONSTRAINT ai_job_attempts CHECK (attempts >= 0 AND attempts <= max_attempts),
  ADD CONSTRAINT ai_job_active_marker CHECK (active_marker),
  ADD CONSTRAINT ai_job_active_state CHECK (
    (status IN ('queued', 'processing')) = (active_marker IS NOT NULL)
  );
