/**
 * Latency check against a running API with the demo seed loaded: `npm run db:reset`, start the API, then `npm run perf -w @spectrace/api`.
 * Sequential requests (latency, not throughput): 20 warm-up requests are discarded, then N measured. Exit code 1 if any p95 misses its target.
 * Environment: API_URL (default http://localhost:3000), SEED_DEMO_PASSWORD, PERF_N (default 200).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TARGET, summarise, type Result } from './scenarios';

const base = process.env.API_URL ?? 'http://localhost:3000';
const password = process.env.SEED_DEMO_PASSWORD ?? 'Demo!pass-dev-only-1';
const N = Number(process.env.PERF_N ?? 200);
const WARMUP = 20;

type Session = { cookie: string };
async function login(email: string): Promise<Session> {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'perf' }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`login ${email}: ${res.status} ${await res.text()}`);
  return { cookie: (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') };
}

async function call<T = unknown>(s: Session, method: string, path: string, body?: unknown, expect = 200): Promise<{ ms: number; body: T }> {
  const t0 = performance.now();
  const res = await fetch(`${base}/api${path}`, { method, headers: { cookie: s.cookie, 'content-type': 'application/json', 'x-requested-with': 'perf' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  const ms = performance.now() - t0;
  if (res.status !== expect) throw new Error(`${method} ${path}: expected ${expect}, got ${res.status} ${text.slice(0, 200)}`);
  return { ms, body: text ? (JSON.parse(text) as T) : (undefined as T) };
}

const results: Result[] = [];
async function measure(name: string, target: number, once: (i: number) => Promise<number>, setup?: (i: number) => Promise<void>) {
  const samples: number[] = [];
  for (let i = 0; i < WARMUP + N; i++) {
    if (setup) await setup(i);
    const ms = await once(i);
    if (i >= WARMUP) samples.push(ms);
  }
  const r = summarise(name, target, samples);
  results.push(r);
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${name.padEnd(46)} p50 ${r.p50.toFixed(1).padStart(7)}  p95 ${r.p95.toFixed(1).padStart(7)}  max ${r.max.toFixed(1).padStart(7)}  (target ${target})`);
}

interface Page<T> { items: T[] }
interface Created { id: string; currentVersionNumber: number; currentVersion: { id: string } }

async function main() {
  const [owner, re, qa, reviewer] = await Promise.all(['owner@spectrace.test', 're@spectrace.test', 'qa@spectrace.test', 'reviewer@spectrace.test'].map(login));
  const projects = (await call<Page<{ id: string; name: string }>>(owner, 'GET', '/projects?pageSize=100')).body.items;
  // Seeded project A holds the demo data; PERF_PROJECT overrides it.
  const pid = process.env.PERF_PROJECT ?? '00000000-0000-4000-8000-000000000100';
  const project = projects.find((x) => x.id === pid) ?? projects[0];
  const P = `/projects/${pid}`;
  console.log(`API ${base}, project ${project.name}, ${N} measured requests per scenario after ${WARMUP} warm-up\n`);

  const lists: [string, string][] = [
    ['GET requirements page 1', `${P}/requirements`],
    ['GET requirements search+status', `${P}/requirements?search=login&status=active`],
    ['GET requirements hasStaleTests', `${P}/requirements?hasStaleTests=true`],
    ['GET requirements page 2 size 10', `${P}/requirements?page=2&pageSize=10`],
    ['GET test cases draft active', `${P}/test-cases?status=draft&lifecycle=active`],
    ['GET test cases stale', `${P}/test-cases?stale=true`],
    ['GET impact flags open', `${P}/impact-flags?status=open`],
    ['GET impact flags needs_update', `${P}/impact-flags?status=resolved&decision=needs_update`],
    ['GET audit events', `${P}/audit-events`],
    ['GET audit events entityType=requirement', `${P}/audit-events?entityType=requirement`],
    ['GET ai jobs', `${P}/ai-jobs`],
    ['GET ai jobs failed generation', `${P}/ai-jobs?status=failed&type=generation`],
  ];
  for (const [name, path] of lists) await measure(name, TARGET.list, async () => (await call(owner, 'GET', path)).ms);
  await measure('GET dashboard', TARGET.dashboard, async () => (await call(owner, 'GET', `${P}/dashboard`)).ms);

  const run = Date.now();
  const unique = (what: string, i: number) => `Perf ${what} ${run}-${i}`;

  await measure('M1 create requirement', TARGET.mutation, async (i) => (await call(re, 'POST', `${P}/requirements`, { title: unique('req', i), statement: 'Perf statement', criteria: [{ text: 'First' }, { text: 'Second' }] }, 201)).ms);

  // M2: edit a requirement that three active test cases link to, rewording AC-01 each time (diff and merge path).
  const target = (await call<Created>(re, 'POST', `${P}/requirements`, { title: unique('edited', 0), statement: 'Perf statement', criteria: [{ text: 'First' }, { text: 'Second' }] }, 201)).body;
  for (let k = 0; k < 3; k++) {
    await call(qa, 'POST', `${P}/test-cases`, { title: unique('linked', k), steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK', links: [{ requirementId: target.id, criterionCode: 'AC-01' }] }, 201);
  }
  let version = target.currentVersionNumber;
  await measure('M2 edit requirement (diff, 3 linked tests)', TARGET.mutation, async (i) => {
    const r = await call<{ version: { versionNumber: number } }>(re, 'POST', `/requirements/${target.id}/versions`, { expectedVersion: version, title: unique('edited', 0), statement: 'Perf statement', criteria: [{ code: 'AC-01', text: `First, wording ${i}` }, { code: 'AC-02', text: 'Second' }] }, 201);
    version = r.body.version.versionNumber;
    return r.ms;
  });

  await measure('M3 create test case (2 links)', TARGET.mutation, async (i) => (await call(qa, 'POST', `${P}/test-cases`, { title: unique('tc', i), steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK', links: [{ requirementId: target.id, criterionCode: 'AC-02' }, { requirementId: target.id, criterionCode: null }] }, 201)).ms);

  const tc = (await call<Created>(qa, 'POST', `${P}/test-cases`, { title: unique('tc-edit', 0), steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK' }, 201)).body;
  let tcVersion = tc.currentVersionNumber;
  await measure('M4 edit test case', TARGET.mutation, async (i) => {
    const r = await call<{ versionNumber: number }>(qa, 'POST', `/test-cases/${tc.id}/versions`, { expectedVersion: tcVersion, title: unique('tc-edit', 0), steps: [{ action: 'Do', expected: `Done ${i}` }], expectedResult: 'OK' }, 201);
    tcVersion = r.body.versionNumber;
    return r.ms;
  });

  // M5: QA makes the drafts (untimed), the reviewer approves them (timed).
  let draftVersion = '';
  await measure('M5 review (approve a draft)', TARGET.mutation, async () => (await call(reviewer, 'POST', `/test-case-versions/${draftVersion}/reviews`, { decision: 'approved' }, 201)).ms, async (i) => {
    draftVersion = (await call<Created>(qa, 'POST', `${P}/test-cases`, { title: unique('draft', i), steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK' }, 201)).body.currentVersion.id;
  });

  // M6: setup edits the requirement so a flag exists on a fresh test case; the resolve is timed.
  const r6 = (await call<Created>(re, 'POST', `${P}/requirements`, { title: unique('resolve', 0), statement: 'Perf statement', criteria: [{ text: 'First' }] }, 201)).body;
  let v6 = r6.currentVersionNumber;
  let flagId = '';
  await measure('M6 resolve flag (still_valid)', TARGET.mutation, async () => (await call(reviewer, 'POST', `/impact-flags/${flagId}/resolve`, { decision: 'still_valid', expectedToVersion: v6 }, 200)).ms, async (i) => {
    await call(qa, 'POST', `${P}/test-cases`, { title: unique('flagged', i), steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK', links: [{ requirementId: r6.id, criterionCode: 'AC-01' }] }, 201);
    const e = await call<{ version: { versionNumber: number } }>(re, 'POST', `/requirements/${r6.id}/versions`, { expectedVersion: v6, title: unique('resolve', 0), statement: 'Perf statement', criteria: [{ code: 'AC-01', text: `First ${i}` }] }, 201);
    v6 = e.body.version.versionNumber;
    flagId = (await call<Page<{ id: string }>>(reviewer, 'GET', `${P}/impact-flags?status=open&requirementId=${r6.id}`)).body.items[0].id;
  });

  // M7: the AI request returns without waiting for the model (NFR-PERF-004). A fresh requirement each time (untimed),
  // so a request never meets its own earlier job. Run the API with LLM_MOCK_DELAY_MS=0.
  let aiVersion = '';
  await measure('M7 request AI analysis (202)', TARGET.mutation, async () => (await call(qa, 'POST', `/requirement-versions/${aiVersion}/analysis-jobs`, undefined, 202)).ms, async (i) => {
    aiVersion = (await call<Created>(re, 'POST', `${P}/requirements`, { title: unique('ai', i), statement: 'Perf statement', criteria: [{ text: 'First' }] }, 201)).body.currentVersion.id;
  });

  const dir = join(__dirname, 'results');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().slice(0, 10)}.json`);
  writeFileSync(file, JSON.stringify({ api: base, n: N, results }, null, 2));
  console.log(`\nresults written to ${file}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
