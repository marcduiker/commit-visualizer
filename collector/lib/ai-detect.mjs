// AI-assisted commit detection heuristics.
// Operates on the full commit message (subject + body) and the commit author.
// Purely collector-side: the visualization only ever reads the resulting
// boolean/confidence.
//
// Bots that are not AI (dependabot[bot], Dapr Bot, GitHub Actions Bot) must not
// match: a dependency bump or a CI commit is automated, not AI-assisted.

const AI_TOOLS = '(copilot|cursor|claude|gemini|chatgpt|codex|openai|devin|aider|windsurf|llm|\\bai\\b)';

export const DEFAULT_AI_PATTERNS = [
  // Trailers naming an AI tool: Co-authored-by, Assisted-by, Generated-by.
  new RegExp(`\\b(co-authored-by|assisted-by|generated-by):.*${AI_TOOLS}`, 'i'),
  // "Generated with [Claude Code]" and similar footers.
  new RegExp(`generated (with|by).*${AI_TOOLS}`, 'i'),
  /🤖|\(ai\)|\[ai\]/i,
  // The Copilot coding agent signs off as copilot-swe-agent[bot].
  /signed-off-by:.*copilot/i,
];

// Commits authored by an AI agent itself, which may carry no AI trailer.
// Matched on the author's name/email, never on a first name alone ("Claude"
// is also a person's name).
export const AI_AUTHOR_PATTERNS = [
  /copilot-swe-agent/i,
  /^copilot$/i, // GitHub's display name for the Copilot coding agent
  /\+copilot@users\.noreply\.github\.com$/i,
  /\b(claude|codex|devin-ai-integration|cursor-agent)\[bot\]/i,
];

// Automated accounts that are not AI: dependency bots, CI. Matched on the
// commit author only. A bot trailer (Co-authored-by: Dapr Bot) on a human's
// squashed PR does not make the commit a bot commit.
export const BOT_AUTHOR_PATTERNS = [
  /\[bot\]/i, // dependabot[bot], renovate[bot], github-actions[bot], ...
  /^github actions bot$/i,
  /^action@github\.com$/i,
  /^github-actions(\[bot\])?@users\.noreply\.github\.com$/i,
];

/**
 * Commit kind: "ai" when AI-assisted (an AI agent account is also a [bot],
 * so AI wins), "bot" when the author is another automated account, else "human".
 * @param {boolean} aiAssisted result of detectAi
 * @param {{name?: string, email?: string}} [author] commit author
 * @returns {'human' | 'ai' | 'bot'}
 */
export function classifyKind(aiAssisted, author = {}) {
  if (aiAssisted) return 'ai';
  const fields = [author.name, author.email].filter(Boolean);
  if (BOT_AUTHOR_PATTERNS.some((p) => fields.some((f) => p.test(f)))) return 'bot';
  return 'human';
}

/**
 * @param {string} message full commit message
 * @param {RegExp[]} patterns message patterns
 * @param {{name?: string, email?: string}} [author] commit author
 * @returns {{ aiAssisted: boolean, confidence: number }}
 */
export function detectAi(message, patterns = DEFAULT_AI_PATTERNS, author = {}) {
  let confidence = 0;
  if (message) {
    for (const pattern of patterns) {
      if (pattern.test(message)) confidence += 1;
    }
  }
  const fields = [author.name, author.email].filter(Boolean);
  if (AI_AUTHOR_PATTERNS.some((p) => fields.some((f) => p.test(f)))) confidence += 1;
  return { aiAssisted: confidence > 0, confidence };
}
