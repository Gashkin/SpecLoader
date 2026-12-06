// Work host bindings. Create a fresh instance per resume, inside the authenticated Work call.
// This module has no imports or runtime dependencies. Keep raw connector replies inside the host.
const requireFact = condition => { if (!condition) throw new Error('Unverified Work source.'); };
const exactWorkId = value => typeof value === 'string' && value.length <= 64 && /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(value);
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const notionStatus = new Set(['Backlog', 'Ready', 'Selected for Execution', 'Product Refinement', 'In Progress', 'Blocked', 'In Verification', 'Done']);
const jobConclusions = new Set(['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required', 'stale']);

// Work connectors can return nested MCP envelopes or JSON in a text content block.
function payload(reply) {
  requireFact(reply && !reply.isError);
  if (reply.structuredContent != null) return payload(reply.structuredContent);
  if (Array.isArray(reply.content) && reply.content[0]?.type === 'text') return payload(JSON.parse(reply.content[0].text));
  if (Array.isArray(reply) && reply[0]?.type === 'text') return payload(JSON.parse(reply[0].text));
  return reply;
}

function positiveId(text) {
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
}

async function ownedJson(call, name) {
  const path = `/SpecLoader/${name}`;
  let cursor;
  const cursors = new Set();
  const candidates = [];
  do {
    const page = await call('mcp__codex_apps__library_list', {
      surface: 'library', library_path: '/SpecLoader', recursive: false, include_folders: false, limit: 200,
      ...(cursor && { cursor }),
    });
    requireFact(Array.isArray(page.items) && !page.warnings?.length && page.external_connectors_accessed !== true);
    candidates.push(...page.items.filter(item => item.name === name && item.path === path));
    if (candidates.length > 1) return null;
    cursor = page.next_cursor;
    requireFact(cursor === null || (typeof cursor === 'string' && cursor.length > 0 && !cursors.has(cursor)));
    cursors.add(cursor);
  } while (cursor);
  if (!candidates.length) return null;

  // library_path addresses owned Library folders. This scope must be designated private in project setup.
  // The list/read connectors do not enumerate outgoing sharing ACLs.
  const item = candidates[0];
  requireFact(item.surface === 'library' && item.kind === 'file' && item.is_shared !== true && !item.shared_library_folder_ref
    && (item.visibility === undefined || item.visibility === 'private') && item.library_file_id && item.file_id && Object.hasOwn(item, 'version_id') && Number.isFinite(Date.parse(item.modified_at))
    && Number.isSafeInteger(item.size_bytes) && item.size_bytes > 0 && item.size_bytes <= 32768);
  // Brand-new native files may expose null as their version. Bind every window to the listed backing file and modification instant.
  const fileVersion = item.version_id === null ? null : String(item.version_id);
  requireFact(fileVersion === null || fileVersion.length > 0);
  const lines = [];
  let start = 1;
  for (;;) {
    const read = await call('mcp__codex_apps__library_read', {
      read: [{ ref_id: item.library_file_id, ...(fileVersion !== null && { version_id: fileVersion }), start_line: start, max_lines: 200 }],
    });
    const part = read.results?.[0];
    requireFact(read.results?.length === 1 && !read.warnings?.length && !part.warnings?.length && part.file_provider === 'native'
      && part.library_file_id === item.library_file_id && part.file_id === item.file_id && part.version_id === fileVersion
      && Date.parse(part.modified_at) === Date.parse(item.modified_at) && part.name === name
      && part.surface === 'library' && part.start_line === start && part.size_bytes === item.size_bytes
      && Array.isArray(part.content) && part.content.every(line => typeof line === 'string')
      && Number.isSafeInteger(part.end_line) && part.end_line >= start && part.end_line <= item.size_bytes
      && part.content.join('\n').split('\n').length === part.end_line - start + 1);
    lines.push(part.content.join('\n'));
    if (part.has_more === false) {
      requireFact(part.end_line === part.total_lines);
      break;
    }
    requireFact(part.has_more === true && part.next_start_line === part.end_line + 1);
    start = part.next_start_line;
  }
  return JSON.parse(lines.join('\n'));
}

function projectSettings(project) {
  requireFact(project && typeof project === 'object' && Object.keys(project).every(k => ['repository', 'board', 'notionQueryTool'].includes(k)));
  const { repository, board, notionQueryTool = 'mcp__codex_apps__notion_6dc248b8e3e0_query_data_sources' } = project;
  requireFact(typeof repository === 'string' && /^[a-z\d][a-z\d-]*\/[\w.-]+$/i.test(repository)
    && new RegExp(`^collection://${uuid}$`).test(board) && /^mcp__codex_apps__notion_[a-f0-9_]+_query_data_sources$/.test(notionQueryTool));
  return { repository, board, notionQueryTool };
}

/** Resolve the project owner's one-time configuration before reading a checkpoint. Pass the active repository to verify it. */
export async function loadResumeProject(tools, expectedRepository) {
  const config = await ownedJson(async (name, args) => payload(await tools[name](args)), 'SpecLoader-Resume-Project.json');
  const project = projectSettings(config);
  requireFact(expectedRepository === undefined || project.repository === expectedRepository);
  return project;
}

/** Entry point for one Work resume. Resolve the configuration and reuse identical owned-folder listing pages only within this invocation. */
export async function openWorkResume({ tools, repository, workId, now, sha256 }) {
  requireFact(exactWorkId(workId) && typeof repository === 'string');
  const scoped = Object.create(tools);
  const pages = new Map();
  const list = 'mcp__codex_apps__library_list';
  Object.defineProperty(scoped, list, { value(args) {
    const key = JSON.stringify(args);
    if (!pages.has(key)) pages.set(key, tools[list](args));
    return pages.get(key);
  } });
  const project = await loadResumeProject(scoped, repository);
  return createWorkResumeBindings({ tools: scoped, project, workId, now, sha256 });
}

/** Project comes from trusted setup (repository, board collection URL, optional Notion query tool), never the checkpoint. */
export function createWorkResumeBindings({ tools, project, workId, now = () => new Date().toISOString(), sha256 }) {
  requireFact(exactWorkId(workId));
  const { repository, board, notionQueryTool } = projectSettings(project);
  const repoURL = `https://github.com/${repository}`;
  const call = async (name, args) => payload(await tools[name](args));
  const github = (action, args) => call(`mcp__codex_apps__github_${action}`, { repo_full_name: repository, ...args });
  const memo = new Map();
  function once(key, read) {
    if (!memo.has(key)) memo.set(key, read());
    return memo.get(key);
  }

  function boardRow() {
    return once('row', async () => {
      // Project setup verifies the collection schema before enabling these four fields.
      const page = await call(notionQueryTool, { data: { mode: 'sql', data_source_urls: [board],
        query: `SELECT url, "Work ID", "Status", "GitHub Link" FROM "${board}" WHERE "Work ID" = ? LIMIT 2`, params: [workId] } });
      const row = page.results?.[0];
      requireFact(page.data_source_ids?.length === 1 && `collection://${page.data_source_ids[0]}` === board && page.has_more === false
        && page.results?.length === 1 && row['Work ID'] === workId && /^https:\/\/app\.notion\.com\/p\/[0-9a-f]{32}$/.test(row.url));
      return row;
    });
  }

  function pullRequest(row) {
    return once('pr', async () => {
      const prefix = `${repoURL}/pull/`;
      const link = row['GitHub Link'];
      requireFact(typeof link === 'string' && link.startsWith(prefix));
      const number = positiveId(link.slice(prefix.length));
      requireFact(number);
      const pr = await call('mcp__codex_apps__github_get_pr_info', { repository_full_name: repository, pr_number: number });
      requireFact(pr?.url === link && pr.number === number && typeof pr.title === 'string' && pr.title.split(/[^A-Z0-9-]+/).includes(workId)
        && /^[a-f0-9]{40}$/.test(pr.head_sha) && ['open', 'closed'].includes(pr.state) && typeof pr.merged === 'boolean'
        && (!pr.merged || pr.state === 'closed'));
      return pr;
    });
  }

  // A prior head remains usable if the authoritative Story page itself cites this exact job.
  async function storyCitesJob(row, jobURL) {
    const page = await once('page', () => call(notionQueryTool.replace(/query_data_sources$/, 'fetch'), { id: row.url }));
    if (page.id?.replace(/-/g, '') !== row.url.split('/').pop() || typeof page.text !== 'string') return false;
    const ancestor = page.text.match(/<ancestor-path>([\s\S]*?)<\/ancestor-path>/)?.[1];
    const content = page.text.match(/<content>([\s\S]*?)<\/content>/)?.[1];
    return ancestor?.includes(`<parent-data-source url="${board}"`) && content?.includes(`](${jobURL})`);
  }

  let materialClaims;

  async function checkedJob(pointer, row, pr) {
    const { authority, locator, kind, field, revision } = pointer;
    const prefix = `${repoURL}/actions/runs/`;
    requireFact(authority === 'GitHub Actions' && kind === 'pinned' && field === 'conclusion' && typeof locator === 'string'
      && locator.startsWith(prefix) && /^[a-f0-9]{40}$/.test(revision));
    const ids = locator.slice(prefix.length).match(/^([1-9]\d*)\/job\/([1-9]\d*)$/);
    requireFact(ids && prefix + ids[0] === locator && positiveId(ids[1]) && positiveId(ids[2]));
    requireFact(revision === pr.head_sha || await storyCitesJob(row, locator));
    const runs = await once(`runs:${revision}`, () => github('fetch_commit_workflow_runs', { commit_sha: revision, event: 'pull_request' }));
    requireFact(runs.workflow_runs?.some(run => run.id === Number(ids[1])));
    const jobs = await once(`jobs:${ids[1]}`, () => github('fetch_workflow_run_jobs', { run_id: Number(ids[1]) }));
    const job = jobs.jobs?.find(candidate => candidate.id === Number(ids[2]) && candidate.run_id === Number(ids[1]));
    requireFact(job?.status === 'completed' && jobConclusions.has(job.conclusion));
    return job;
  }

  // A question to the Product Owner requires the current linked PR and a successful current-head job. It makes no readiness determination.
  async function acceptanceEvidence(row) {
    const pr = await pullRequest(row);
    const statusClaim = materialClaims?.find(c => c.authority === 'Notion' && c.locator === row.url && c.field === 'Status' && c.kind === 'mutable');
    const prClaim = materialClaims?.find(c => c.authority === 'GitHub' && c.locator === pr.url && c.field === 'state' && c.kind === 'mutable');
    const jobs = materialClaims?.filter(c => c.authority === 'GitHub Actions' && c.field === 'conclusion' && c.kind === 'pinned') ?? [];
    requireFact(statusClaim && prClaim && (pr.merged || pr.state === 'open') && jobs.length > 0);
    for (const claim of jobs) {
      requireFact(claim.revision === pr.head_sha && (await checkedJob(claim, row, pr)).conclusion === 'success');
    }
  }

  async function current(pointer) {
    requireFact(pointer.workId === workId);
    const { authority, locator, kind, field } = pointer;
    const row = await boardRow();
    if (authority === 'Notion' && kind === 'mutable' && locator === row.url) {
      const status = row.Status;
      requireFact(notionStatus.has(status));
      if (field === 'Status') return { revision: status, value: status };
      if (field === 'resumeQuestion') return {
        revision: status, value: `What is the delivery state and next permitted action for ${workId}?`,
        derivedBy: 'SpecLoader delivery-question rule using the Notion Work ID and Status.',
      };
      requireFact(field === 'nextAction');
      if (status === 'In Verification') await acceptanceEvidence(row);
      return {
        revision: status,
        value: status === 'In Verification' ? 'Ask the Product Owner for an acceptance decision.' : 'Read the current Story and check the recorded decision with the Product Owner.',
        derivedBy: 'SpecLoader next-action rule using the Notion Status and, for an acceptance question, linked verification evidence.',
        limitation: 'Asking for a decision does not establish readiness, completion of all required checks, or product acceptance.',
      };
    }
    const pr = await pullRequest(row);
    if (authority === 'GitHub' && kind === 'mutable' && field === 'state' && locator === pr.url) {
      return { revision: `${pr.head_sha}:${pr.state}:${pr.merged}`, value: pr.merged ? 'merged' : pr.state,
        permitsNext: pr.merged || pr.state === 'open', limitation: 'PR state covers merge only. Product acceptance is recorded separately.' };
    }
    const job = await checkedJob(pointer, row, pr);
    const currentHead = pointer.revision === pr.head_sha;
    return { revision: pointer.revision, ...(sha256 ? { valueSha256: await sha256(job.conclusion) } : { value: job.conclusion }),
      permitsNext: job.conclusion === 'success' && currentHead,
      limitation: 'This result covers only this job at the stated commit.',
      ...(!currentHead && { additionalLimitation: 'This is historical evidence for a previous PR head.' }) };
  }

  return {
    async findCheckpoints(id) {
      if (id !== workId) return [];
      const checkpoint = await ownedJson(call, `SpecLoader-Resume-${id}.json`);
      if (!checkpoint) return [];
      requireFact(checkpoint.workId === id && Array.isArray(checkpoint.claims));
      const permitted = {
        'Notion/resumeQuestion': ['question'], 'Notion/nextAction': ['next'], 'Notion/Status': ['open', 'answer'],
        'GitHub/state': ['answer', 'open'], 'GitHub Actions/conclusion': ['answer', 'open'],
      };
      requireFact(checkpoint.claims.every(c => permitted[`${c.authority}/${c.field}`]?.includes(c.role)));
      materialClaims = checkpoint.claims.filter(c => c.role === 'answer' || c.role === 'open');
      return [{ private: true, checkpoint }];
    },
    async readClaim(pointer) {
      try {
        const projection = await current(pointer);
        return { access: 'allowed', ...pointer, ...projection, capturedAt: now() };
      } catch {
        return { access: 'unavailable' };
      }
    },
  };
}
