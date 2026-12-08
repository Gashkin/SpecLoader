import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createWorkResumeBindings, loadResumeProject, openWorkResume } from './resume-work.mjs';
import { createCheckpoint, resumeWork } from './resume.mjs';

const workId = 'DEMO-T-123';
const repository = 'example/governance';
const board = 'collection://10000000-0000-4000-8000-000000000001';
const project = { repository, board };
const head = 'a'.repeat(40);
const time = '2026-01-01T10:00:00Z';
const rowURL = `https://app.notion.com/p/${'b'.repeat(32)}`;
const prURL = `https://github.com/${repository}/pull/3`;
const jobURL = `https://github.com/${repository}/actions/runs/77/job/88`;
const list = 'mcp__codex_apps__library_list';
const read = 'mcp__codex_apps__library_read';
const query = 'mcp__codex_apps__notion_6dc248b8e3e0_query_data_sources';
const prInfo = 'mcp__codex_apps__github_get_pr_info';
const runs = 'mcp__codex_apps__github_fetch_commit_workflow_runs';
const jobs = 'mcp__codex_apps__github_fetch_workflow_run_jobs';
const fetchPage = query.replace('query_data_sources', 'fetch');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const action = { workId, authority: 'GitHub Actions', kind: 'pinned', revision: head, field: 'conclusion', locator: jobURL };

function fileFixture(name, value, version = '2') {
  const serialized = JSON.stringify(value, null, 2);
  const lines = serialized.split('\n');
  const item = { name, path: `/SpecLoader/${name}`, kind: 'file', surface: 'library', library_file_id: 'stable', file_id: 'backing',
    size_bytes: Buffer.byteLength(serialized), version_id: version, modified_at: time };
  const tools = {
    async [list](args) {
      assert.equal(args.library_path, '/SpecLoader');
      assert.equal(args.recursive, false);
      const page = args.cursor === 'next' ? { items: [item], next_cursor: null } : { items: [], next_cursor: 'next' };
      return { structuredContent: { structuredContent: { ...page, warnings: [], external_connectors_accessed: false } } };
    },
    async [read]({ read: [request] }) {
      assert.equal(request.ref_id, item.library_file_id);
      assert.equal(request.version_id, version ?? undefined);
      const start = request.start_line;
      const end = Math.min(start + 3, lines.length);
      const part = { ...item, file_provider: 'native', content: [lines.slice(start - 1, end).join('\n')],
        start_line: start, end_line: end, total_lines: lines.length, next_start_line: end + 1, has_more: end < lines.length };
      return { structuredContent: { results: [part], warnings: [] } };
    },
  };
  return { tools, item };
}

function fixture(editClaims = claims => claims) {
  const checkpoint = createCheckpoint({ workId, claims: editClaims([
    ['question', 'Notion', rowURL, 'resumeQuestion', 'mutable', 'Ready', 'OLD QUESTION'],
    ['answer', 'GitHub', prURL, 'state', 'mutable', head + ':open:false', 'open'],
    ['answer', 'GitHub Actions', jobURL, 'conclusion', 'pinned', head, 'success'],
    ['open', 'Notion', rowURL, 'Status', 'mutable', 'Ready', 'OLD STATUS'],
    ['next', 'Notion', rowURL, 'nextAction', 'mutable', 'Ready', 'OLD NEXT'],
  ].map(([role, authority, locator, field, kind, revision, value]) => ({ role, authority, locator, field, kind, revision, value, capturedAt: time }))) });
  const { tools, item } = fileFixture(`SpecLoader-Resume-${workId}.json`, checkpoint);
  const row = { url: rowURL, 'Work ID': workId, Status: 'In Verification', 'GitHub Link': prURL };
  const pr = { url: prURL, title: workId + ': bounded task', number: 3, state: 'closed', merged: true, head_sha: head };
  const counters = {};
  Object.assign(tools, {
    async [query]({ data }) {
      assert.deepEqual(data.params, [workId]);
      assert.deepEqual(data.data_source_urls, [board]);
      const result = { results: [row], has_more: false, data_source_ids: [board.slice('collection://'.length)] };
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    },
    async [prInfo](args) { assert.deepEqual(args, { repository_full_name: repository, pr_number: 3 }); return { structuredContent: pr }; },
    async [runs](args) { assert.deepEqual(args, { repo_full_name: repository, commit_sha: head, event: 'pull_request' }); return { workflow_runs: [{ id: 77 }] }; },
    async [jobs](args) { assert.deepEqual(args, { repo_full_name: repository, run_id: 77 }); return { jobs: [{ id: 88, run_id: 77, status: 'completed', conclusion: 'success' }] }; },
  });
  const counted = new Proxy(tools, { get(target, name) { return async args => { counters[name] = (counters[name] ?? 0) + 1; return target[name](args); }; } });
  const bindings = createWorkResumeBindings({ tools: counted, project, workId, now: () => time, sha256 });
  return { tools, bindings, item, pr, row, counters };
}

test('current mutable sources and a digest-verified job resume through paginated native lookup', async () => {
  const { bindings, counters } = fixture();
  const result = await resumeWork({ ...bindings, workId, allowanceBytes: 5000, sha256 });
  assert.equal(result.status, 'complete');
  assert.equal(result.metrics.pinnedReuses, 1);
  assert.match(result.text, /In Verification/);
  assert.match(result.text, /"value":"merged"/);
  assert.match(result.text, /Ask the Product Owner for an acceptance decision/);
  assert.doesNotMatch(result.text, /OLD /);
  for (const name of [query, prInfo, runs, jobs]) assert.equal(counters[name], 1);
  assert.equal(counters[list], 2);
  assert.ok(counters[read] > 1);
});

test('one-time project setup supports versionless native records and enforces active repository identity', async () => {
  const { tools } = fileFixture('SpecLoader-Resume-Project.json', project, null);
  assert.equal((await loadResumeProject(tools, repository)).board, board);
  await assert.rejects(loadResumeProject(tools, 'other/repository'));
  const extraneous = fileFixture('SpecLoader-Resume-Project.json', { ...project, fakeAuthority: 'unsafe' });
  await assert.rejects(loadResumeProject(extraneous.tools));
});

test('duplicate, incoming share, incomplete list, changed version and backing identity fail closed', async () => {
  for (const mutation of ['duplicate', 'shared', 'cursor', 'warning', 'version', 'identity', 'path']) {
    const { tools, item, bindings, counters } = fixture();
    if (mutation === 'duplicate') tools[list] = async () => ({ items: [item, item], next_cursor: null });
    if (mutation === 'shared') item.is_shared = true;
    if (mutation === 'cursor') tools[list] = async () => ({ items: [], next_cursor: 'same' });
    if (mutation === 'warning') tools[list] = async () => ({ items: [], next_cursor: null, warnings: ['incomplete'] });
    if (mutation === 'path') item.path = '/other/' + item.name;
    if (['version', 'identity'].includes(mutation)) {
      const original = tools[read];
      tools[read] = async args => {
        const reply = await original(args);
        const part = reply.structuredContent.results[0];
        if (mutation === 'version') part.version_id = '3'; else part.file_id = 'another';
        return reply;
      };
    }
    const result = await resumeWork({ ...bindings, workId, allowanceBytes: 5000 });
    assert.equal(result.status, 'blocked', mutation);
    assert.equal(counters[query], undefined);
    if (!['version', 'identity'].includes(mutation)) assert.equal(counters[read], undefined);
  }
});

test('rejects wrong work, locator, PR association, pin or job without projecting a value', async () => {
  for (const change of ['work', 'repo', 'board', 'title', 'link', 'pin', 'job', 'run', 'missing', 'denied']) {
    const { bindings, tools, row, pr } = fixture();
    const pointer = { ...action };
    if (change === 'work') pointer.workId += '0';
    if (change === 'repo') pointer.locator = jobURL.replace(repository, 'other/repo');
    if (change === 'board') row['Work ID'] += '0';
    if (change === 'title') pr.title = workId + '0: near match';
    if (change === 'link') row['GitHub Link'] = prURL + '/another';
    if (change === 'pin') pointer.revision = 'b'.repeat(40);
    if (change === 'job') tools[jobs] = async () => ({ jobs: [{ id: 88, run_id: 76, status: 'completed', conclusion: 'success' }] });
    if (change === 'run') tools[runs] = async () => ({ workflow_runs: [] });
    if (change === 'missing') tools[query] = async () => ({ results: [], has_more: false });
    if (change === 'denied') tools[jobs] = async () => ({ isError: true, content: [{ type: 'text', text: 'private raw error' }] });
    assert.deepEqual(await bindings.readClaim(pointer), { access: 'unavailable' }, change);
  }
});

test('historical job after a head change requires the exact evidence link on the trusted Story', async () => {
  for (const citation of [jobURL, jobURL + '0']) {
    const { bindings, tools, pr } = fixture();
    pr.head_sha = 'c'.repeat(40);
    tools[fetchPage] = async ({ id }) => {
      assert.equal(id, rowURL);
      return { id: rowURL.split('/').pop(), text: `<ancestor-path><parent-data-source url="${board}"/></ancestor-path>\n<content>[passing](${citation})</content>` };
    };
    assert.equal((await bindings.readClaim(action)).access, citation === jobURL ? 'allowed' : 'unavailable');
  }
});


test('normal entry binds the active project and shares a listing only within one invocation', async () => {
  const story = fixture();
  const config = fileFixture('SpecLoader-Resume-Project.json', project, null);
  config.item.library_file_id = 'config';
  const configRead = config.tools[read];
  const storyRead = story.tools[read];
  story.tools[read] = args => (args.read[0].ref_id === config.item.library_file_id ? configRead : storyRead)(args);
  let listings = 0;
  story.tools[list] = async () => {
    listings++;
    return { items: [story.item, config.item], next_cursor: null };
  };
  const start = () => openWorkResume({ tools: story.tools, repository, workId, now: () => time });
  for (let invocation = 1; invocation <= 2; invocation++) {
    const bindings = await start();
    assert.equal((await resumeWork({ ...bindings, workId, allowanceBytes: 5000 })).status, 'complete');
    assert.equal(listings, invocation);
  }
  await assert.rejects(openWorkResume({ tools: story.tools, repository: 'another/project', workId }));
});


test('derived fields identify their rule and source, and verified source facts retain their limits', async () => {
  const { bindings, pr } = fixture();
  pr.state = 'open';
  pr.merged = false;
  const result = await resumeWork({ ...bindings, workId, allowanceBytes: 5000, sha256 });
  assert.equal(result.status, 'complete');
  const records = result.text.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  const byField = Object.fromEntries(records.map(row => [row.field, row]));
  assert.match(byField.resumeQuestion.derivedBy, /SpecLoader.*Notion Work ID and Status/);
  assert.match(byField.nextAction.derivedBy, /SpecLoader.*Notion Status/);
  assert.match(byField.nextAction.limitation, /does not establish readiness/);
  assert.match(byField.state.limitation, /Product acceptance is recorded separately/);
  assert.match(byField.conclusion.limitation, /only this job at the stated commit/);
});

test('acceptance question requires the linked PR and material job regardless of claim order', async () => {
  for (const change of ['no-job', 'no-pr', 'no-status', 'closed', 'failure', 'neutral', 'skipped', 'incomplete', 'wrong-role', 'old-head']) {
    const { bindings, tools, pr } = fixture(claims => {
      if (change === 'no-job') claims = claims.filter(c => c.authority !== 'GitHub Actions');
      if (change === 'no-status') claims = claims.filter(c => c.field !== 'Status');
      if (change === 'no-pr') claims = claims.filter(c => c.authority !== 'GitHub');
      if (change === 'wrong-role') claims.find(c => c.field === 'Status').role = 'question';
      if (['failure', 'neutral', 'skipped'].includes(change)) claims.find(c => c.field === 'conclusion').value = change;
      return claims.reverse();
    });
    if (change === 'closed') pr.merged = false;
    if (['failure', 'neutral', 'skipped', 'incomplete'].includes(change)) tools[jobs] = async () => ({ jobs: [{
      id: 88, run_id: 77, status: change === 'incomplete' ? 'in_progress' : 'completed', conclusion: change === 'incomplete' ? null : change,
    }] });
    if (change === 'old-head') {
      pr.head_sha = 'd'.repeat(40);
      tools[fetchPage] = async () => ({ id: rowURL.split('/').pop(), text: `<ancestor-path><parent-data-source url="${board}"/></ancestor-path>\n<content>[prior job](${jobURL})</content>` });
      const receipt = await bindings.readClaim(action);
      assert.equal(receipt.permitsNext, false);
      assert.match(receipt.additionalLimitation, /historical evidence/);
    }
    const result = await resumeWork({ ...bindings, workId, allowanceBytes: 5000, sha256 });
    assert.equal(result.status, change === 'wrong-role' ? 'blocked' : 'partial', change);
    assert.doesNotMatch(result.text, /Ask the Product Owner for an acceptance decision/, change);
    if (['failure', 'neutral', 'skipped'].includes(change)) assert.match(result.text, new RegExp(`"value":"${change}"`), change);
  }
});
