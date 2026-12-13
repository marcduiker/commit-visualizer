// DataStore — loads commits.json, builds CommitModels, indexes by year/week,
// and computes the shared weekly values the hands are scaled against.
// Pure logic, no p5 dependencies.

// Weeks above this percentile reach the full hand length (see handScaleWeek).
const HAND_SCALE_PERCENTILE = 0.95;

class DataStore {
  constructor(json) {
    this.repo = json.repo || '';
    // Org-mode data (collector --org) names the org and lists its repos.
    this.org = json.org || '';
    this.repoCount = (json.repos || []).filter((r) => r.commits > 0).length;
    this.generatedAt = json.generatedAt || '';
    this.commits = (json.commits || []).map((c) => new CommitModel(c));
    this.byYear = new Map();
    for (const c of this.commits) {
      if (!this.byYear.has(c.year)) this.byYear.set(c.year, []);
      this.byYear.get(c.year).push(c);
    }
    this._weekStatsCache = new Map();
  }

  years() {
    return [...this.byYear.keys()].sort((a, b) => b - a);
  }

  commitsFor(year) {
    return this.byYear.get(year) || [];
  }

  // 52 buckets per year: { count, lines, ai, bot }.
  weekStats(year) {
    if (this._weekStatsCache.has(year)) return this._weekStatsCache.get(year);
    const buckets = Array.from({ length: 52 }, () => ({ count: 0, lines: 0, ai: 0, bot: 0 }));
    for (const c of this.commitsFor(year)) {
      const b = buckets[c.weekIndex()];
      b.count += 1;
      b.lines += c.magnitude;
      if (c.kind === 'ai') b.ai += 1;
      else if (c.kind === 'bot') b.bot += 1;
    }
    this._weekStatsCache.set(year, buckets);
    return buckets;
  }

  // The weekly value both dials scale their hands against, per metric. It is
  // the HAND_SCALE_PERCENTILE of the weeks with commits across the given
  // years, not the busiest week, so one spike week doesn't shrink every other
  // week to a stub; weeks above it are drawn at full length. A percentile
  // adapts the same way to a quiet single repo and to a busy org.
  handScaleWeek(years, field) {
    const values = [];
    for (const y of years) {
      for (const b of this.weekStats(y)) if (b.count > 0) values.push(b[field]);
    }
    if (values.length === 0) return 0;
    values.sort((a, b) => a - b);
    return values[Math.floor((values.length - 1) * HAND_SCALE_PERCENTILE)];
  }

  handScaleWeekCount(years) { return this.handScaleWeek(years, 'count'); }
  handScaleWeekLines(years) { return this.handScaleWeek(years, 'lines'); }

  // Cumulative commit counts for a year up to a year-fraction (0..1),
  // split by human, AI-assisted and bot, plus the changed lines (insertions +
  // deletions) of all three kinds together.
  cumulativeUpTo(year, fraction) {
    let human = 0;
    let ai = 0;
    let bot = 0;
    let lines = 0;
    for (const c of this.commitsFor(year)) {
      if (c.fraction > fraction) continue;
      if (c.kind === 'ai') ai += 1;
      else if (c.kind === 'bot') bot += 1;
      else human += 1;
      lines += c.magnitude;
    }
    return { human, ai, bot, total: human + ai + bot, lines };
  }
}
