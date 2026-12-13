// Joins the two git passes by hash into the final commit objects
// defined by the spec's JSON contract.

import { detectAi, classifyKind } from './ai-detect.mjs';

/**
 * @param {Map} metadata Map<hash, {hash,date,author,authorEmail,message}>
 * @param {Map} stats    Map<hash, {insertions,deletions,filesChanged}>
 * @param {RegExp[]} aiPatterns
 * @returns {object[]} commits, newest first (git log order preserved)
 */
export function mergeCommits(metadata, stats, aiPatterns) {
  const commits = [];
  for (const meta of metadata.values()) {
    const s = stats.get(meta.hash) || { insertions: 0, deletions: 0, filesChanged: [] };
    const author = { name: meta.author, email: meta.authorEmail };
    const { aiAssisted, confidence } = detectAi(meta.message, aiPatterns, author);
    commits.push({
      hash: meta.hash,
      date: meta.date,
      message: meta.message,
      author: meta.author,
      filesChanged: s.filesChanged,
      insertions: s.insertions,
      deletions: s.deletions,
      kind: classifyKind(aiAssisted, author),
      aiAssisted,
      aiConfidence: confidence,
    });
  }
  return commits;
}
