// Org mode helpers: list an org's public repositories through the GitHub REST
// API and keep a local bare clone of each one up to date. Zero dependencies
// (global fetch, Node >= 18).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Lists the public repositories of a GitHub org, following pagination.
 * Uses GITHUB_TOKEN from the environment when set (5,000 requests/hour);
 * without it the API allows 60 requests/hour, enough for orgs of a few
 * hundred repos.
 * @returns {Promise<{name, cloneUrl, defaultBranch, fork, archived, empty}[]>}
 */
export async function listOrgRepos(org) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'commit-visualizer-collector' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const repos = [];
  let url = `https://api.github.com/orgs/${encodeURIComponent(org)}/repos?type=public&per_page=100`;
  while (url) {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const hint = res.status === 403 || res.status === 429
        ? ' (rate limited? set GITHUB_TOKEN and retry)'
        : res.status === 404 ? ` (no org named "${org}"?)` : '';
      throw new Error(`GitHub API ${res.status} for ${url}${hint}`);
    }
    for (const r of await res.json()) {
      repos.push({
        name: r.name,
        cloneUrl: r.clone_url,
        defaultBranch: r.default_branch,
        fork: r.fork,
        archived: r.archived,
        empty: r.size === 0,
      });
    }
    const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '');
    url = next ? next[1] : null;
  }
  return repos.sort((a, b) => a.name.localeCompare(b.name));
}

function git(args, opts = {}) {
  return spawnSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}

/**
 * Makes sure <cloneDir>/<name>.git is a full bare clone with the default
 * branch up to date: clones it the first time (no blob filter, so the numstat
 * pass has every object), fetches on later runs unless noFetch is set.
 * @returns {string} path to the bare repository
 */
export function ensureBareClone(repo, cloneDir, { noFetch = false } = {}) {
  mkdirSync(cloneDir, { recursive: true });
  const path = join(cloneDir, `${repo.name}.git`);
  const branchRef = `refs/heads/${repo.defaultBranch}`;
  if (!existsSync(path)) {
    const r = git(['clone', '--bare', '--quiet', '--no-filter', repo.cloneUrl, path]);
    if (r.status !== 0) throw new Error(`git clone ${repo.cloneUrl} failed: ${r.stderr.trim()}`);
  } else if (!noFetch) {
    const r = git(['-C', path, 'fetch', '--quiet', 'origin', `+${branchRef}:${branchRef}`]);
    if (r.status !== 0) throw new Error(`git fetch in ${path} failed: ${r.stderr.trim()}`);
  }
  return path;
}
