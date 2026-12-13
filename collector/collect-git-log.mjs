#!/usr/bin/env node
// Collector CLI: turns a git repository into the commits.json file consumed
// by the p5.js visualization (see ../README.md). Zero dependencies (Node >= 18).
//
// Usage:
//   node collector/collect-git-log.mjs --repo <path> --out <commits.json> [options]
//   node collector/collect-git-log.mjs --org <github-org> --out <commits.json> [options]

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMetadata, parseNumstat } from './lib/git-log-parser.mjs';
import { mergeCommits } from './lib/merge.mjs';
import { DEFAULT_AI_PATTERNS } from './lib/ai-detect.mjs';
import { listOrgRepos, ensureBareClone } from './lib/github-org.mjs';

const HELP = `Usage: node collector/collect-git-log.mjs --repo <path> --out <file> [options]
       node collector/collect-git-log.mjs --org <github-org> --out <file> [options]

Options:
  --repo <path>           Repository to scan (default: .)
  --org <name>            Scan every public repo of this GitHub org instead
                          (uses GITHUB_TOKEN from the environment if set)
  --clone-dir <dir>       Org mode: where the bare clones are kept
                          (default: collector/.repos/<org>)
  --no-fetch              Org mode: reuse existing clones without fetching
  --include-forks         Org mode: include forked repos (skipped by default)
  --skip-archived         Org mode: skip archived repos (included by default)
  --exclude <a,b,...>     Org mode: repo names to skip
  --only <a,b,...>        Org mode: scan only these repo names (forks and
                          archived repos included when named)
  --out <file>            Output JSON path (default: commits.json)
  --branch <ref>          Ref to walk (default: HEAD; in org mode each
                          repo's default branch)
  --since <date>          Only commits after this date
  --until <date>          Only commits before this date
  --max-commits <n>       Cap commit count (most recent N)
  --include-merges        Include merge commits (excluded by default)
  --ai-patterns <file>    JSON file with regex strings overriding AI detection
  --pretty                Pretty-print the JSON output
  --help                  Show this help
`;

function parseArgs(argv) {
  const args = {
    repo: '.', out: 'commits.json', branch: 'HEAD',
    includeMerges: false, pretty: false, aiPatterns: null,
    org: null, cloneDir: null, noFetch: false, includeForks: false,
    skipArchived: false, exclude: [], only: [],
  };
  const list = (v) => (v || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--repo': args.repo = next(); break;
      case '--out': args.out = next(); break;
      case '--branch': args.branch = next(); args.branchSet = true; break;
      case '--org': args.org = next(); break;
      case '--clone-dir': args.cloneDir = next(); break;
      case '--no-fetch': args.noFetch = true; break;
      case '--include-forks': args.includeForks = true; break;
      case '--skip-archived': args.skipArchived = true; break;
      case '--exclude': args.exclude = list(next()); break;
      case '--only': args.only = list(next()); break;
      case '--since': args.since = next(); break;
      case '--until': args.until = next(); break;
      case '--max-commits': args.maxCommits = parseInt(next(), 10); break;
      case '--include-merges': args.includeMerges = true; break;
      case '--ai-patterns': args.aiPatterns = next(); break;
      case '--pretty': args.pretty = true; break;
      case '--help': console.log(HELP); process.exit(0);
      default: console.error(`Unknown argument: ${a}\n${HELP}`); process.exit(1);
    }
  }
  return args;
}

function assertGitRepo(repo) {
  const r = spawnSync('git', ['-C', repo, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (r.error && r.error.code === 'ENOENT') {
    console.error('Error: git binary not found on PATH.');
    process.exit(1);
  }
  if (r.status !== 0 || r.stdout.trim() !== 'true') {
    console.error(`Error: ${repo} is not a git repository.`);
    process.exit(1);
  }
}

function hasCommits(repo, branch) {
  const r = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', branch], { encoding: 'utf8' });
  return r.status === 0;
}

// Detects partial (promisor) clones: metadata is local but blobs are fetched
// on demand, which makes the numstat pass fail or crawl when the
// promisor remote is unreachable or the object database is damaged.
function checkPartialClone(repo) {
  const promisor = spawnSync('git', ['-C', repo, 'config', '--get', 'remote.origin.promisor'], { encoding: 'utf8' });
  const filter = spawnSync('git', ['-C', repo, 'config', '--get', 'remote.origin.partialclonefilter'], { encoding: 'utf8' });
  const shallow = spawnSync('git', ['-C', repo, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8' });
  const isPartial = promisor.status === 0 && promisor.stdout.trim() === 'true';
  const isShallow = shallow.stdout.trim() === 'true';
  if (isPartial || isShallow) {
    console.error('[collector] WARNING: this is a ' +
      (isPartial ? `partial clone (filter: ${(filter.stdout || '').trim() || 'unknown'})` : 'shallow clone') + '.');
    console.error('[collector] Blob objects may be missing locally; the numstat pass will try to fetch them on demand.');
    console.error('[collector] If a pass fails with "not in the object database" / "could not fetch", copy-paste one of:');
    console.error(`[collector]   git -C ${repo} fetch --refetch origin    # repair in place (downloads all missing objects)`);
    console.error(`[collector]   git clone --no-filter https://github.com/dapr/dapr ${repo}-full   # or re-clone fully, then use ${repo}-full as --repo`);
    console.error('[collector] Continuing with degraded data if the numstat pass fails.');
  }
}

function writeOutput(output, out, pretty) {
  const outPath = resolve(out);
  const tmpPath = outPath + '.tmp';
  writeFileSync(tmpPath, JSON.stringify(output, null, pretty ? 2 : 0));
  renameSync(tmpPath, outPath); // atomic: no partial output on failure
  console.error(`[collector] wrote ${outPath}`);
  return outPath;
}

function loadAiPatterns(args) {
  if (!args.aiPatterns) return DEFAULT_AI_PATTERNS;
  const raw = JSON.parse(readFileSync(args.aiPatterns, 'utf8'));
  return raw.map((s) => new RegExp(s, 'i'));
}

// Runs both git passes over one repository (work tree or bare) and returns
// its commits plus any warnings. An empty repo yields no commits.
async function collectRepo(repoPath, branch, args, aiPatterns, label) {
  if (!hasCommits(repoPath, branch)) {
    console.error(`[collector] ${label}: no commits on ${branch}, skipped`);
    return { commits: [], warnings: [] };
  }

  // Bounding args are forwarded to git itself so huge repos never get walked fully.
  const logArgs = [branch];
  if (!args.includeMerges) logArgs.push('--no-merges');
  if (args.since) logArgs.push(`--since=${args.since}`);
  if (args.until) logArgs.push(`--until=${args.until}`);
  if (args.maxCommits) logArgs.push(`--max-count=${args.maxCommits}`);

  checkPartialClone(repoPath);

  const warnings = [];
  console.error(`[collector] ${label}: pass 1/2 metadata...`);
  const metadata = await parseMetadata(repoPath, logArgs); // fatal on failure
  console.error(`[collector] ${label}: pass 2/2 numstat... (${metadata.size} commits)`);
  let stats;
  try {
    stats = await parseNumstat(repoPath, logArgs);
  } catch (err) {
    warnings.push(`${label}: numstat pass failed: ${err.message}`);
    console.error(`[collector] WARNING: ${err.message}`);
    console.error('[collector] Continuing without line stats (insertions/deletions = 0). To fix, run:');
    console.error(`[collector]   git -C ${repoPath} fetch --refetch origin`);
    stats = new Map();
  }

  const commits = mergeCommits(metadata, stats, aiPatterns);
  const aiCount = commits.filter((c) => c.aiAssisted).length;
  console.error(`[collector] ${label}: merged ${commits.length} commits (${aiCount} AI-assisted flagged${warnings.length ? ', DEGRADED: ' + warnings.length + ' pass(es) failed' : ''})`);
  return { commits, warnings };
}

async function collectSingleRepo(args, aiPatterns) {
  assertGitRepo(args.repo);
  const repoName = resolve(args.repo).split('/').pop();
  const { commits, warnings } = await collectRepo(args.repo, args.branch, args, aiPatterns, repoName);
  writeOutput({ repo: repoName, generatedAt: new Date().toISOString(), warnings, commits }, args.out, args.pretty);
  if (warnings.length > 0) {
    console.error('[collector] Next steps — fix the repo, then re-run:');
    console.error(`[collector]   git -C ${args.repo} fetch --refetch origin`);
    console.error(`[collector]   node collector/collect-git-log.mjs --repo ${args.repo} --out ${args.out}` +
      (args.since ? ` --since ${args.since}` : '') + (args.maxCommits ? ` --max-commits ${args.maxCommits}` : ''));
  }
}

// Org mode: every public repo of a GitHub org, each kept as a bare clone in
// --clone-dir, collected one after the other and written as one file. Each
// commit gets a `repo` field; a commit that appears in more than one repo
// (shared history) is kept once, under the first repo in name order.
async function collectOrg(args, aiPatterns) {
  const org = args.org;
  const cloneDir = resolve(args.cloneDir || join(dirname(fileURLToPath(import.meta.url)), '.repos', org));
  console.error(`[collector] listing public repos of ${org}...`);
  const all = await listOrgRepos(org);
  const skipped = [];
  const known = new Set(all.map((r) => r.name));
  for (const n of [...args.only, ...args.exclude]) {
    if (!known.has(n)) console.error(`[collector] WARNING: ${org} has no public repo named "${n}"`);
  }
  // A repo named in --only is scanned even when it is a fork or archived.
  const repos = all.filter((r) => {
    let why = null;
    if (args.only.length) {
      if (!args.only.includes(r.name)) why = 'not in --only';
      else if (r.empty) why = 'empty';
      return !why;
    }
    if (args.exclude.includes(r.name)) why = 'excluded';
    else if (r.fork && !args.includeForks) why = 'fork';
    else if (r.archived && args.skipArchived) why = 'archived';
    else if (r.empty) why = 'empty';
    if (why) skipped.push(`${r.name} (${why})`);
    return !why;
  });
  console.error(`[collector] ${all.length} public repos, scanning ${repos.length}` +
    (skipped.length ? `; skipping ${skipped.join(', ')}` : ''));
  console.error(`[collector] clones in ${cloneDir}`);

  const warnings = [];
  const perRepo = [];
  const seen = new Set();
  let commits = [];
  for (const [i, r] of repos.entries()) {
    const label = `[${i + 1}/${repos.length}] ${org}/${r.name}`;
    let path;
    try {
      console.error(`[collector] ${label}: ${args.noFetch ? 'using clone' : 'clone/fetch'}...`);
      path = ensureBareClone(r, cloneDir, { noFetch: args.noFetch });
    } catch (err) {
      warnings.push(`${r.name}: ${err.message}`);
      console.error(`[collector] WARNING: ${err.message} — skipped`);
      perRepo.push({ name: r.name, commits: 0, skipped: true });
      continue;
    }
    const branch = args.branchSet ? args.branch : `refs/heads/${r.defaultBranch}`;
    const res = await collectRepo(path, branch, args, aiPatterns, label);
    warnings.push(...res.warnings);
    let kept = 0;
    for (const c of res.commits) {
      if (seen.has(c.hash)) continue;
      seen.add(c.hash);
      commits.push({ ...c, repo: r.name });
      kept++;
    }
    perRepo.push({ name: r.name, commits: kept, archived: r.archived });
  }

  // Newest first across all repos, like a single repo's git log.
  commits.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const aiCount = commits.filter((c) => c.aiAssisted).length;
  console.error(`[collector] ${org}: ${commits.length} commits from ${perRepo.filter((p) => p.commits > 0).length} repos (${aiCount} AI-assisted flagged)`);
  writeOutput({
    repo: org,
    org,
    generatedAt: new Date().toISOString(),
    repos: perRepo,
    warnings,
    commits,
  }, args.out, args.pretty);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const aiPatterns = loadAiPatterns(args);
  if (args.org) await collectOrg(args, aiPatterns);
  else await collectSingleRepo(args, aiPatterns);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
