// CommitModel — one parsed JSON commit. Pure data + math, no p5 dependencies,
// so it can be unit-tested in Node.

// Thousands separators for the line counts: 12345 -> "12,345".
function formatCount(n) {
  return n.toLocaleString('en-US');
}

// RGB per commit kind, shared by the bursts and the count labels:
// white = human, red = AI-assisted, blue = bot (dependabot, CI).
const KIND_RGB = {
  human: [255, 255, 255],
  ai: [255, 60, 60],
  bot: [80, 160, 255],
};

class CommitModel {
  constructor(raw) {
    this.hash = raw.hash;
    this.date = new Date(raw.date);
    this.message = raw.message || '';
    this.author = raw.author || '';
    this.repo = raw.repo || ''; // set in org-mode data only
    this.filesChanged = raw.filesChanged || [];
    this.insertions = raw.insertions || 0;
    this.deletions = raw.deletions || 0;
    this.aiAssisted = !!raw.aiAssisted;
    // 'human' | 'ai' | 'bot'. Older commits.json files have no kind: derive it.
    this.kind = KIND_RGB[raw.kind] ? raw.kind : (this.aiAssisted ? 'ai' : 'human');
    this.magnitude = this.insertions + this.deletions;
    this.year = this.date.getUTCFullYear();
    this.fraction = this.fractionOfYear();
  }

  // Fraction of the year elapsed at this commit's date, 0..1, leap-safe.
  // Jan 1 00:00 UTC = 0, Jan 1 next year = 1.
  fractionOfYear() {
    const start = Date.UTC(this.year, 0, 1);
    const end = Date.UTC(this.year + 1, 0, 1);
    const t = this.date.getTime();
    return Math.min(1, Math.max(0, (t - start) / (end - start)));
  }

  // Angle on the dial: Jan 1 at the top (-90°), clockwise.
  angleOfYear() {
    return -Math.PI / 2 + this.fraction * Math.PI * 2;
  }

  weekIndex() {
    return Math.min(51, Math.floor(this.fraction * 52));
  }
}
