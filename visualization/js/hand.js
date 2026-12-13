// Hand — the variable-length clock hand. Its length shows the current week's
// commit count or changed lines (the dials' `metric`), scaled linearly
// against a shared weekly value across both dials (the 95th percentile week,
// see DataStore.handScaleWeek) and capped at full length; the width is fixed. Lerps so the hand
// "breathes" between weeks.
//
// The hand tracks both metrics all the time, and every trail point records
// both, so switching the metric redraws the whole inner graph at once.

const HAND_WEIGHT = 2;
const HAND_METRICS = ['commits', 'lines'];

class Hand {
  constructor() {
    // Lengths as a fraction (0..1) of the dial's max hand radius.
    this.length = { commits: 0, lines: 0 };
    this.target = { commits: 0, lines: 0 };
    this.tipX = 0;
    this.tipY = 0;
    this.trail = []; // past tips: { angle, commits, lines }
  }

  resetTrail() {
    this.trail = [];
  }

  // scaleCount/scaleLines: the weekly values that reach full length.
  setTarget(count, lines, scaleCount, scaleLines) {
    this.target.commits = scaleCount > 0 ? Math.min(1, count / scaleCount) : 0;
    this.target.lines = scaleLines > 0 ? Math.min(1, lines / scaleLines) : 0;
  }

  update(dt) {
    const k = Math.min(1, dt * 6);
    for (const m of HAND_METRICS) this.length[m] += (this.target[m] - this.length[m]) * k;
  }

  // Vertex-based trail of past tip positions: shows the level of each week
  // even after the hand has moved on.
  drawTrail(cx, cy, maxRadius, metric) {
    if (this.trail.length < 2) return;
    push();
    noFill();
    stroke(255, 255, 255, 90);
    strokeWeight(1);
    beginShape();
    for (const p of this.trail) {
      const r = p[metric] * maxRadius;
      vertex(cx + cos(p.angle) * r, cy + sin(p.angle) * r);
    }
    endShape();
    pop();
  }

  draw(cx, cy, angle, maxRadius, metric, color_) {
    const r = this.length[metric] * maxRadius;
    const x2 = cx + cos(angle) * r;
    const y2 = cy + sin(angle) * r;
    this.tipX = x2;
    this.tipY = y2;
    this.trail.push({ angle, commits: this.length.commits, lines: this.length.lines });
    if (this.trail.length > 4000) this.trail.shift();
    push();
    stroke(red(color_), green(color_), blue(color_), 220);
    strokeWeight(HAND_WEIGHT);
    line(cx, cy, x2, y2);
    // Glowing tip.
    noStroke();
    fill(255, 255, 255, 230);
    circle(x2, y2, HAND_WEIGHT * 2.5);
    pop();
  }
}
