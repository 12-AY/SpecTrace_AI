/**
 * Database integrity suite (NFR-INT-001, FR-REQ-018/019, FR-TC-013, FR-AUD-003,
 * FR-REV-011, FR-PRJ-012). Verifies the hand-written CHECKs and triggers from
 * migrations 0002 and 0003. Must pass on postgres:16 (closes TBD-15).
 */
import type { Client } from 'pg';
import { IDS, connect, seedBase, sqlstateOf, truncateAll } from '../setup/db';

const { u1, u2, p, p2, r, rv1, rv2, tc, tv1 } = IDS;
const ST001 = 'ST001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const FK_VIOLATION = '23503';

let c: Client;
beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await truncateAll(c);
  await seedBase(c);
});

const addRequirementVersion2 = () =>
  c.query(
    `INSERT INTO requirement_version(id,project_id,requirement_id,version_number,title,statement,created_by_id)
     VALUES ($1,$2,$3,2,'Login','s2',$4)`,
    [rv2, p, r, u1],
  );

/** The two statements of an approval. The review must come first (tcv_guard), and both must commit together (deferred trigger). */
const approveStatements = async () => {
  await c.query(
    `INSERT INTO review(project_id,test_case_version_id,reviewer_id,decision) VALUES ($1,$2,$3,'approved')`,
    [p, tv1, u1],
  );
  await c.query(`UPDATE test_case_version SET status='approved' WHERE id=$1 AND status='draft'`, [tv1]);
};
const approveCommitted = async () => {
  await c.query('BEGIN');
  await approveStatements();
  await c.query('COMMIT');
};

const openFlag = () =>
  c.query(
    `INSERT INTO impact_flag(project_id,test_case_id,test_case_version_id,requirement_id,from_requirement_version,to_requirement_version,updated_at)
     VALUES ($1,$2,$3,$4,1,2,now())`,
    [p, tc, tv1, r],
  );

describe('schema presence (guards against a missing migration or `prisma db push`)', () => {
  const expectedTriggers = [
    'requirement_version_immutable',
    'acceptance_criterion_immutable',
    'audit_event_append_only',
    'review_append_only',
    'tcv_guard',
    'test_link_guard',
    'review_status_consistent',
    'membership_has_owner',
    'sync_test_case_mirror',
    'impact_flag_guard',
    'ai_job_guard',
  ];
  const expectedChecks = [
    'users_email_normalised',
    'project_archived_at',
    'membership_roles_len',
    'requirement_title_key_normalised',
    'criterion_code_format',
    'tcv_ai_job',
    'review_feedback_on_reject',
    'flag_state',
    'flag_open_marker',
    'ai_job_requested_count',
    'ai_job_active_marker',
    'ai_job_attempts',
    'ai_job_active_state',
    'ai_job_terminal_state',
    'flag_versions_ordered',
    'flag_note_required',
  ];

  it('has every integrity trigger', async () => {
    const { rows } = await c.query<{ tgname: string }>(`SELECT tgname FROM pg_trigger WHERE NOT tgisinternal`);
    const names = rows.map((x) => x.tgname);
    for (const t of expectedTriggers) expect(names).toContain(t);
  });

  it('has every named CHECK constraint', async () => {
    const { rows } = await c.query<{ conname: string }>(`SELECT conname FROM pg_constraint WHERE contype = 'c'`);
    const names = rows.map((x) => x.conname);
    for (const k of expectedChecks) expect(names).toContain(k);
  });
});

describe('immutability and append-only tables', () => {
  it('requirement_version rejects UPDATE', async () => {
    expect(await sqlstateOf(c, () => c.query(`UPDATE requirement_version SET statement='x' WHERE id=$1`, [rv1]))).toBe(ST001);
  });
  it('requirement_version rejects DELETE', async () => {
    expect(await sqlstateOf(c, () => c.query(`DELETE FROM requirement_version`))).toBe(ST001);
  });
  it('acceptance_criterion rejects DELETE', async () => {
    expect(await sqlstateOf(c, () => c.query(`DELETE FROM acceptance_criterion`))).toBe(ST001);
  });
  it('audit_event is append-only', async () => {
    const state = await sqlstateOf(c, async () => {
      await c.query(
        `INSERT INTO audit_event(project_id,entity_type,entity_id,action) VALUES ($1,'project',$1,'project.created')`,
        [p],
      );
      await c.query(`DELETE FROM audit_event`);
    });
    expect(state).toBe(ST001);
  });
  it('review is append-only', async () => {
    await approveCommitted();
    expect(await sqlstateOf(c, () => c.query(`UPDATE review SET feedback='x'`))).toBe(ST001);
  });
});

describe('check constraints', () => {
  it('rejects a malformed criterion code', async () => {
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO acceptance_criterion(requirement_version_id,number,code,text,position) VALUES ($1,2,'AC-9','t',2)`, [rv1]),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
  it('rejects a duplicate normalized title key', async () => {
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO requirement(project_id,title,title_key,created_by_id,updated_at) VALUES ($1,'LOGIN','login',$2,now())`, [p, u1]),
    );
    expect(state).toBe(UNIQUE_VIOLATION);
  });
  it('rejects a title key that is not normalised', async () => {
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO requirement(project_id,title,title_key,created_by_id,updated_at) VALUES ($1,'Foo','Foo',$2,now())`, [p, u1]),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
  it('rejects a rejection with no feedback (NULL-safe check)', async () => {
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO review(project_id,test_case_version_id,reviewer_id,decision) VALUES ($1,$2,$3,'rejected')`, [p, tv1, u1]),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
  it('rejects a generation job with count outside 1..10', async () => {
    await addRequirementVersion2();
    const state = await sqlstateOf(c, () =>
      c.query(
        `INSERT INTO ai_job(project_id,requirement_id,target_requirement_version_id,requested_by_id,type,requested_count,updated_at)
         VALUES ($1,$2,$3,$4,'generation',11,now())`,
        [p, r, rv2, u1],
      ),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
  it('rejects a generation job with NULL count', async () => {
    await addRequirementVersion2();
    const state = await sqlstateOf(c, () =>
      c.query(
        `INSERT INTO ai_job(project_id,requirement_id,target_requirement_version_id,requested_by_id,type,updated_at)
         VALUES ($1,$2,$3,$4,'generation',now())`,
        [p, r, rv2, u1],
      ),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
});

describe('review atomicity (FR-REV-002, FR-REV-011)', () => {
  it('rejects a status change with no review row', async () => {
    expect(await sqlstateOf(c, () => c.query(`UPDATE test_case_version SET status='approved' WHERE id=$1`, [tv1]))).toBe(ST001);
  });
  it('rejects a lone review insert at commit (deferred trigger)', async () => {
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO review(project_id,test_case_version_id,reviewer_id,decision) VALUES ($1,$2,$3,'approved')`, [p, tv1, u1]),
    );
    expect(state).toBe(ST001);
  });
  it('commits review plus status change and syncs the test_case mirror', async () => {
    expect(await sqlstateOf(c, approveStatements)).toBeNull();
    const { rows } = await c.query(`SELECT current_status FROM test_case WHERE id=$1`, [tc]);
    expect(rows[0].current_status).toBe('approved');
  });
  it('rejects a second review of the same version', async () => {
    await approveCommitted();
    const state = await sqlstateOf(c, () =>
      c.query(`INSERT INTO review(project_id,test_case_version_id,reviewer_id,decision,feedback) VALUES ($1,$2,$3,'rejected','no')`, [p, tv1, u1]),
    );
    expect(state).toBe(UNIQUE_VIOLATION);
  });
  it('rejects any further status change after a decision', async () => {
    await approveCommitted();
    expect(await sqlstateOf(c, () => c.query(`UPDATE test_case_version SET status='rejected' WHERE id=$1`, [tv1]))).toBe(ST001);
  });
  it('rejects content edits on a test case version', async () => {
    expect(await sqlstateOf(c, () => c.query(`UPDATE test_case_version SET title='z' WHERE id=$1`, [tv1]))).toBe(ST001);
  });
  it('exactly one of two parallel reviews commits (second loses on the unique index)', async () => {
    const other = await connect();
    try {
      const review = async (client: Client) => {
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO review(project_id,test_case_version_id,reviewer_id,decision,feedback) VALUES ($1,$2,$3,'rejected','x')`,
            [p, tv1, u1],
          );
          await client.query(`UPDATE test_case_version SET status='rejected' WHERE id=$1 AND status='draft'`, [tv1]);
          await client.query('COMMIT');
          return 'ok';
        } catch (e) {
          await client.query('ROLLBACK').catch(() => undefined);
          return (e as { code?: string }).code ?? 'UNKNOWN';
        }
      };
      const results = await Promise.all([review(c), review(other)]);
      expect(results.filter((x) => x === 'ok')).toHaveLength(1);
      expect(results).toContain(UNIQUE_VIOLATION);
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM review WHERE test_case_version_id=$1`, [tv1]);
      expect(rows[0].n).toBe(1);
    } finally {
      await other.end();
    }
  });
});

describe('test_link guard and project isolation', () => {
  it('lets linked_at_requirement_version advance', async () => {
    await addRequirementVersion2();
    expect(await sqlstateOf(c, () => c.query(`UPDATE test_link SET linked_at_requirement_version=2`))).toBeNull();
  });
  it('does not let it go back', async () => {
    await addRequirementVersion2();
    await c.query(`UPDATE test_link SET linked_at_requirement_version=2`);
    expect(await sqlstateOf(c, () => c.query(`UPDATE test_link SET linked_at_requirement_version=1`))).toBe(ST001);
  });
  it('forbids deleting a link', async () => {
    expect(await sqlstateOf(c, () => c.query(`DELETE FROM test_link`))).toBe(ST001);
  });
  it('rejects a link whose project differs from the requirement project (composite FK)', async () => {
    await c.query(`INSERT INTO project(id,name,created_by_id,updated_at) VALUES ($1,'Q',$2,now())`, [p2, u1]);
    const state = await sqlstateOf(c, () =>
      c.query(
        `INSERT INTO test_link(project_id,test_case_version_id,requirement_id,linked_at_requirement_version) VALUES ($1,$2,$3,1)`,
        [p2, tv1, r],
      ),
    );
    expect(state).toBe(FK_VIOLATION);
  });
});

describe('impact flags', () => {
  it('allows one open flag per (version, requirement)', async () => {
    await addRequirementVersion2();
    expect(await sqlstateOf(c, openFlag)).toBeNull();
    expect(await sqlstateOf(c, openFlag)).toBe(UNIQUE_VIOLATION);
  });
  it('requires a note unless the decision is still_valid', async () => {
    await addRequirementVersion2();
    await openFlag();
    const state = await sqlstateOf(c, () =>
      c.query(`UPDATE impact_flag SET status='resolved',open_marker=NULL,decision='needs_update',resolved_by_id=$1,resolved_at=now()`, [u1]),
    );
    expect(state).toBe(CHECK_VIOLATION);
  });
  it('allows a new open flag after the old one is resolved', async () => {
    await addRequirementVersion2();
    await openFlag();
    await c.query(`UPDATE impact_flag SET status='resolved',open_marker=NULL,decision='still_valid',resolved_by_id=$1,resolved_at=now()`, [u1]);
    expect(await sqlstateOf(c, openFlag)).toBeNull();
  });
});

describe('impact_flag guard (P1-2a, DR-001)', () => {
  it('rejects DELETE of an open and of a resolved flag', async () => {
    await addRequirementVersion2();
    await openFlag();
    expect(await sqlstateOf(c, () => c.query('DELETE FROM impact_flag'))).toBe(ST001);
    await c.query(`UPDATE impact_flag SET status='resolved',open_marker=NULL,decision='still_valid',resolved_by_id=$1,resolved_at=now()`, [u1]);
    expect(await sqlstateOf(c, () => c.query('DELETE FROM impact_flag'))).toBe(ST001);
  });
  it('a resolved flag rejects any UPDATE', async () => {
    await addRequirementVersion2();
    await openFlag();
    await c.query(`UPDATE impact_flag SET status='resolved',open_marker=NULL,decision='still_valid',resolved_by_id=$1,resolved_at=now()`, [u1]);
    expect(await sqlstateOf(c, () => c.query(`UPDATE impact_flag SET note='changed my mind'`))).toBe(ST001);
    expect(await sqlstateOf(c, () => c.query(`UPDATE impact_flag SET decision='obsolete', note='x'`))).toBe(ST001);
  });
  it('rejects changing the test case version, the requirement or from_requirement_version', async () => {
    await addRequirementVersion2();
    await openFlag();
    expect(await sqlstateOf(c, () => c.query('UPDATE impact_flag SET requirement_id = gen_random_uuid()'))).not.toBeNull();
    expect(await sqlstateOf(c, () => c.query('UPDATE impact_flag SET test_case_version_id = gen_random_uuid()'))).not.toBeNull();
    expect(await sqlstateOf(c, () => c.query('UPDATE impact_flag SET from_requirement_version = 0'))).not.toBeNull();
    expect(await sqlstateOf(c, () => c.query(`UPDATE impact_flag SET created_at = created_at - interval '1 day'`))).toBe(ST001);
  });
  it('rejects lowering to_requirement_version', async () => {
    await addRequirementVersion2();
    await openFlag();
    // The new version 3 exists so the foreign key allows the first move; the second (back to 2) is the one that must fail.
    await c.query(`INSERT INTO requirement_version(id,project_id,requirement_id,version_number,title,statement,created_by_id)
                  VALUES (gen_random_uuid(),$1,$2,3,'Login','s3',$3)`, [p, r, u1]);
    await c.query('UPDATE impact_flag SET to_requirement_version = 3');
    expect(await sqlstateOf(c, () => c.query('UPDATE impact_flag SET to_requirement_version = 2'))).toBe(ST001);
  });
  it('an open flag accepts a merge (to up, new changed_criteria) and then a resolve', async () => {
    await addRequirementVersion2();
    await openFlag();
    await c.query(`INSERT INTO requirement_version(id,project_id,requirement_id,version_number,title,statement,created_by_id)
                  VALUES (gen_random_uuid(),$1,$2,3,'Login','s3',$3)`, [p, r, u1]);
    expect(await sqlstateOf(c, () => c.query(`UPDATE impact_flag SET to_requirement_version = 3, changed_criteria = '[{"code":"AC-01","change":"removed"}]'::jsonb`))).toBeNull();
    expect(await sqlstateOf(c, () => c.query(`UPDATE impact_flag SET status='resolved',open_marker=NULL,decision='obsolete',note='gone',resolved_by_id=$1,resolved_at=now()`, [u1]))).toBeNull();
    const { rows } = await c.query('SELECT to_requirement_version, status FROM impact_flag');
    expect(rows[0]).toEqual({ to_requirement_version: 3, status: 'resolved' });
  });
});

describe('membership and ai_job invariants', () => {
  it('blocks demoting the last owner at commit', async () => {
    const state = await sqlstateOf(c, () => c.query(`UPDATE membership SET roles='{reviewer}' WHERE user_id=$1`, [u1]));
    expect(state).toBe(ST001);
  });
  it('allows demoting an owner when another owner exists', async () => {
    const state = await sqlstateOf(c, async () => {
      await c.query(`UPDATE membership SET roles='{owner}' WHERE user_id=$1`, [u2]);
      await c.query(`UPDATE membership SET roles='{reviewer}' WHERE user_id=$1`, [u1]);
    });
    expect(state).toBeNull();
  });
  it('allows only one active job per (requirement version, type)', async () => {
    await addRequirementVersion2();
    const insert = () =>
      c.query(
        `INSERT INTO ai_job(project_id,requirement_id,target_requirement_version_id,requested_by_id,type,requested_count,updated_at)
         VALUES ($1,$2,$3,$4,'generation',5,now())`,
        [p, r, rv2, u1],
      );
    expect(await sqlstateOf(c, insert)).toBeNull();
    expect(await sqlstateOf(c, insert)).toBe(UNIQUE_VIOLATION);
  });
});

describe('ai_job guard (P2-1b, DR-001)', () => {
  /** A queued analysis job on requirement version 2; returns its id. */
  const queuedJob = async (): Promise<string> => {
    await addRequirementVersion2();
    const res = await c.query(
      `INSERT INTO ai_job(project_id,requirement_id,target_requirement_version_id,requested_by_id,type,updated_at)
       VALUES ($1,$2,$3,$4,'analysis',now()) RETURNING id`,
      [p, r, rv2, u1],
    );
    return res.rows[0].id as string;
  };
  const run = (sql: string, id: string) => sqlstateOf(c, () => c.query(sql, [id]));
  const CLAIM = `UPDATE ai_job SET status='processing', attempts=attempts+1 WHERE id=$1`;
  const COMPLETE = `UPDATE ai_job SET status='completed', active_marker=NULL, result='{}', finished_at=now() WHERE id=$1`;
  const FAIL = `UPDATE ai_job SET status='failed', active_marker=NULL, error_code='PROVIDER_ERROR', finished_at=now() WHERE id=$1`;
  const REQUEUE = `UPDATE ai_job SET status='queued' WHERE id=$1`;

  it('ai_job rejects DELETE of a queued and of a finished job', async () => {
    const id = await queuedJob();
    expect(await run(`DELETE FROM ai_job WHERE id=$1`, id)).toBe(ST001);
    await c.query(CLAIM, [id]);
    await c.query(COMPLETE, [id]);
    expect(await run(`DELETE FROM ai_job WHERE id=$1`, id)).toBe(ST001);
  });

  it.each([['completed', COMPLETE], ['failed', FAIL]])('a %s ai_job rejects any UPDATE', async (_status, finish) => {
    const id = await queuedJob();
    await c.query(CLAIM, [id]);
    await c.query(finish, [id]);
    expect(await run(`UPDATE ai_job SET updated_at=now() WHERE id=$1`, id)).toBe(ST001);
    expect(await run(REQUEUE, id)).toBe(ST001);
  });

  it.each([
    'project_id = gen_random_uuid()',
    'requirement_id = gen_random_uuid()',
    'target_requirement_version_id = gen_random_uuid()',
    'requested_by_id = gen_random_uuid()',
    "type = 'generation', requested_count = 1",
    'requested_count = 2',
    'max_attempts = 5',
    "queued_at = queued_at - interval '1 minute'",
  ])('ai_job rejects changing %s', async (assignment) => {
    const id = await queuedJob();
    expect(await run(`UPDATE ai_job SET status='processing', attempts=attempts+1, ${assignment} WHERE id=$1`, id)).toBe(ST001);
  });

  it('ai_job allows queued to processing only with attempts + 1', async () => {
    const id = await queuedJob();
    expect(await run(`UPDATE ai_job SET status='processing' WHERE id=$1`, id)).toBe(ST001);
    expect(await run(`UPDATE ai_job SET status='processing', attempts=attempts+2 WHERE id=$1`, id)).toBe(ST001);
    expect(await run(CLAIM, id)).toBeNull();
  });

  it('ai_job allows processing to queued, completed and failed with attempts unchanged, and rejects queued to completed', async () => {
    const id = await queuedJob();
    expect(await run(COMPLETE, id)).toBe(ST001);
    expect(await run(CLAIM, id)).toBeNull();
    expect(await run(REQUEUE, id)).toBeNull();
    expect(await run(CLAIM, id)).toBeNull();
    expect(await run(COMPLETE, id)).toBeNull();
  });

  it('ai_job_terminal_state rejects a completed job without result or finished_at, and a failed job without error_code', async () => {
    const id = await queuedJob();
    await c.query(CLAIM, [id]);
    for (const sql of [
      `UPDATE ai_job SET status='completed', active_marker=NULL, finished_at=now() WHERE id=$1`,
      `UPDATE ai_job SET status='completed', active_marker=NULL, result='{}' WHERE id=$1`,
      `UPDATE ai_job SET status='failed', active_marker=NULL, finished_at=now() WHERE id=$1`,
    ]) {
      expect(await run(sql, id)).toBe(CHECK_VIOLATION);
    }
    expect(await run(FAIL, id)).toBeNull();
  });
});
