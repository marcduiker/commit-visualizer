// Streaming parsers for the two git log passes. Each function spawns git,
// parses stdout incrementally via readline, and never holds the full git
// output in memory — important for dapr/dapr-scale repositories.

import { spawn } from 'node:child_process';
import readline from 'node:readline';

const US = '\x1f'; // field separator
const RS = '\x1e'; // record separator

function spawnGit(repo, args) {
  const child = spawn('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  return { child, getStderr: () => stderr };
}

async function waitForExit(child, getStderr, what) {
  const code = await new Promise((resolve) => child.on('close', resolve));
  if (code !== 0) {
    throw new Error(`git ${what} failed (exit ${code}): ${getStderr().trim()}`);
  }
}

/**
 * Pass 1 — metadata. Returns Map<hash, {hash,date,author,authorEmail,message}>.
 * Format: %H US %ad US %an US %ae US %B RS  (message body may span lines).
 * git ends every record with a newline after RS, so each record after the
 * first starts with "\n"; it is stripped so the hash matches the other passes.
 */
export async function parseMetadata(repo, logArgs) {
  const { child, getStderr } = spawnGit(repo, [
    'log', ...logArgs, '--date=iso-strict', `--format=%H${US}%ad${US}%an${US}%ae${US}%B${RS}`,
  ]);
  const commits = new Map();
  let buffer = '';
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    buffer += line + '\n';
    let idx;
    while ((idx = buffer.indexOf(RS)) !== -1) {
      const record = buffer.slice(0, idx).replace(/^\n+/, '').replace(/\n$/, '');
      buffer = buffer.slice(idx + 1);
      if (!record.trim()) continue;
      const parts = record.split(US);
      if (parts.length < 5) continue;
      const [hash, date, author, authorEmail, ...rest] = parts;
      commits.set(hash, { hash, date, author, authorEmail, message: rest.join(US).trim() });
    }
  });
  await new Promise((resolve) => rl.on('close', resolve));
  await waitForExit(child, getStderr, 'log (metadata)');
  return commits;
}

/**
 * Pass 2 — per-file stats. Returns Map<hash, {insertions, deletions, filesChanged}>.
 * Format: %H RS followed by numstat lines "ins\tdel\tpath".
 */
export async function parseNumstat(repo, logArgs) {
  const { child, getStderr } = spawnGit(repo, [
    'log', ...logArgs, '--numstat', `--format=%H${RS}`,
  ]);
  const stats = new Map();
  let currentHash = null;
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    if (line.includes(RS)) {
      currentHash = line.split(RS)[0];
      if (currentHash && !stats.has(currentHash)) {
        stats.set(currentHash, { insertions: 0, deletions: 0, filesChanged: [] });
      }
      return;
    }
    if (!currentHash || !line.trim()) return;
    const [ins, del, ...pathParts] = line.split('\t');
    const entry = stats.get(currentHash);
    // Binary files report "-" for counts; treat as 0.
    entry.insertions += ins === '-' ? 0 : parseInt(ins, 10) || 0;
    entry.deletions += del === '-' ? 0 : parseInt(del, 10) || 0;
    entry.filesChanged.push(pathParts.join('\t'));
  });
  await new Promise((resolve) => rl.on('close', resolve));
  await waitForExit(child, getStderr, 'log (numstat)');
  return stats;
}
