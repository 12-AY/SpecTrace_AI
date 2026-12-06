import { Client } from 'pg';

export const IDS = {
  u1: '00000000-0000-4000-8000-000000000001',
  u2: '00000000-0000-4000-8000-000000000002',
  p: '00000000-0000-4000-8000-000000000010',
  p2: '00000000-0000-4000-8000-000000000011',
  r: '00000000-0000-4000-8000-000000000020',
  rv1: '00000000-0000-4000-8000-000000000021',
  rv2: '00000000-0000-4000-8000-000000000022',
  tc: '00000000-0000-4000-8000-000000000030',
  tv1: '00000000-0000-4000-8000-000000000031',
} as const;

export async function connect(): Promise<Client> {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  // A leaked lock must fail loudly in seconds, not look like a mysterious 30-second hook timeout.
  await client.query(`SET lock_timeout = '10s'`);
  return client;
}

/** Empties every table except Prisma's bookkeeping. TRUNCATE does not fire row triggers. */
export async function truncateAll(c: Client): Promise<void> {
  const { rows } = await c.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  const list = rows.map((r) => `"${r.tablename}"`).join(', ');
  await c.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

/**
 * Base fixture: two users, project P (u1 owner+reviewer, u2 QA), a requirement
 * with version 1 and AC-01, a test case with draft version 1 by u2 linked to AC-01.
 */
export async function seedBase(c: Client): Promise<void> {
  const { u1, u2, p, r, rv1, tc, tv1 } = IDS;
  await c.query(
    `INSERT INTO users(id,email,password_hash,display_name,updated_at)
     VALUES ($1,'a@x.test','h','A',now()),($2,'b@x.test','h','B',now())`,
    [u1, u2],
  );
  await c.query(`INSERT INTO project(id,name,created_by_id,updated_at) VALUES ($1,'P',$2,now())`, [p, u1]);
  await c.query(
    `INSERT INTO membership(project_id,user_id,roles,updated_at)
     VALUES ($1,$2,'{owner,reviewer}',now()),($1,$3,'{qa_engineer}',now())`,
    [p, u1, u2],
  );
  await c.query(
    `INSERT INTO requirement(id,project_id,title,title_key,created_by_id,updated_at)
     VALUES ($1,$2,'Login','login',$3,now())`,
    [r, p, u1],
  );
  await c.query(
    `INSERT INTO requirement_version(id,project_id,requirement_id,version_number,title,statement,created_by_id)
     VALUES ($1,$2,$3,1,'Login','s',$4)`,
    [rv1, p, r, u1],
  );
  await c.query(
    `INSERT INTO acceptance_criterion(requirement_version_id,number,code,text,position) VALUES ($1,1,'AC-01','t',1)`,
    [rv1],
  );
  await c.query(`INSERT INTO test_case(id,project_id,title,created_by_id,updated_at) VALUES ($1,$2,'T',$3,now())`, [tc, p, u2]);
  await c.query(
    `INSERT INTO test_case_version(id,project_id,test_case_id,version_number,title,steps,expected_result,created_by_id)
     VALUES ($1,$2,$3,1,'T','[]','ok',$4)`,
    [tv1, p, tc, u2],
  );
  await c.query(
    `INSERT INTO test_link(project_id,test_case_version_id,requirement_id,criterion_code,linked_at_requirement_version)
     VALUES ($1,$2,$3,'AC-01',1)`,
    [p, tv1, r],
  );
}

/** Runs fn in a transaction and returns the SQLSTATE of the failure, or null if it committed. */
export async function sqlstateOf(c: Client, fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await c.query('BEGIN');
    await fn();
    await c.query('COMMIT');
    return null;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    return (e as { code?: string }).code ?? 'UNKNOWN';
  }
}
