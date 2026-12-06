-- Integrity triggers (hand-written; Prisma never diffs triggers).
-- Source: docs/PLATFORM_ERD.md sections 10 and 11.
-- SQLSTATE ST001 marks a backstop violation: reaching one means a service bug.
-- Every message also starts with "ST001:" because Prisma does not always surface the SQLSTATE
-- (a failure at COMMIT arrives as an unknown-request error carrying only the message text).

CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ST001: % on % is forbidden', TG_OP, TG_TABLE_NAME USING ERRCODE = 'ST001';
END $$;

DROP TRIGGER IF EXISTS requirement_version_immutable ON requirement_version;
CREATE TRIGGER requirement_version_immutable BEFORE UPDATE OR DELETE ON requirement_version
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

DROP TRIGGER IF EXISTS acceptance_criterion_immutable ON acceptance_criterion;
CREATE TRIGGER acceptance_criterion_immutable BEFORE UPDATE OR DELETE ON acceptance_criterion
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

DROP TRIGGER IF EXISTS audit_event_append_only ON audit_event;
CREATE TRIGGER audit_event_append_only BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

DROP TRIGGER IF EXISTS review_append_only ON review;
CREATE TRIGGER review_append_only BEFORE UPDATE OR DELETE ON review
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- test_case_version: only status may change, draft -> approved|rejected,
-- and only after a matching review row exists.
CREATE OR REPLACE FUNCTION tcv_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: test_case_version delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'ST001: only status may change' USING ERRCODE = 'ST001';
  END IF;
  IF NOT (OLD.status = 'draft' AND NEW.status IN ('approved', 'rejected')) THEN
    RAISE EXCEPTION 'ST001: illegal status transition' USING ERRCODE = 'ST001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM review r
                 WHERE r.test_case_version_id = NEW.id
                   AND r.decision::text = NEW.status::text) THEN
    RAISE EXCEPTION 'ST001: status change needs matching review' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tcv_guard ON test_case_version;
CREATE TRIGGER tcv_guard BEFORE UPDATE OR DELETE ON test_case_version
  FOR EACH ROW EXECUTE FUNCTION tcv_guard();

-- test_link: only linked_at_requirement_version may change, and only upward.
CREATE OR REPLACE FUNCTION test_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: test_link delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF (to_jsonb(NEW) - 'linked_at_requirement_version')
       IS DISTINCT FROM (to_jsonb(OLD) - 'linked_at_requirement_version')
     OR NEW.linked_at_requirement_version <= OLD.linked_at_requirement_version THEN
    RAISE EXCEPTION 'ST001: link may only advance linked_at_requirement_version' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS test_link_guard ON test_link;
CREATE TRIGGER test_link_guard BEFORE UPDATE OR DELETE ON test_link
  FOR EACH ROW EXECUTE FUNCTION test_link_guard();

-- G2 backstop: at commit every review must match its version's status.
CREATE OR REPLACE FUNCTION review_status_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM test_case_version v
                 WHERE v.id = NEW.test_case_version_id
                   AND v.status::text = NEW.decision::text) THEN
    RAISE EXCEPTION 'ST001: review without matching status change' USING ERRCODE = 'ST001';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS review_status_consistent ON review;
CREATE CONSTRAINT TRIGGER review_status_consistent AFTER INSERT ON review
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION review_status_consistent();

-- At least one owner per project (backstop; the service locks and checks first).
CREATE OR REPLACE FUNCTION membership_has_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM project p WHERE p.id = OLD.project_id)
     AND NOT EXISTS (SELECT 1 FROM membership m
                     WHERE m.project_id = OLD.project_id AND 'owner' = ANY (m.roles)) THEN
    RAISE EXCEPTION 'ST001: project must keep at least one owner' USING ERRCODE = 'ST001';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS membership_has_owner ON membership;
CREATE CONSTRAINT TRIGGER membership_has_owner AFTER UPDATE OR DELETE ON membership
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION membership_has_owner();

-- Keep test_case.title / current_status mirrored from the current version (G3).
CREATE OR REPLACE FUNCTION sync_test_case_mirror() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE test_case
     SET title = NEW.title, current_status = NEW.status
   WHERE id = NEW.test_case_id AND current_version_number = NEW.version_number;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS sync_test_case_mirror ON test_case_version;
CREATE TRIGGER sync_test_case_mirror AFTER INSERT OR UPDATE OF status ON test_case_version
  FOR EACH ROW EXECUTE FUNCTION sync_test_case_mirror();
