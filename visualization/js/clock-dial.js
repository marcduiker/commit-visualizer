// ClockDial — one year rendered as a clock face: rim, week ticks, month
// labels, fireworks on the rim, the variable-length hand. Zoom remaps the
// angular window so a month can expand to fill the dial.

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

class ClockDial {
  constructor(cx, cy, radius, year, store) {
    this.cx = cx;
    this.cy = cy;
    this.radius = radius;
    this.year = year;
    this.store = store;
    this.hand = new Hand();
    this.fireworks = [];
    this.fired = new Set();
    this.zoom = { center: 0.5, span: 1 }; // span 1 = full year
  }

  setPosition(cx, cy, radius) {
    this.cx = cx; this.cy = cy; this.radius = radius;
  }

  // Map a year-fraction to a screen angle, honoring the zoom window.
  screenAngle(f) {
    const z = this.zoom;
    const f0 = z.center - z.span / 2;
    return -Math.PI / 2 + ((f - f0) / z.span) * Math.PI * 2;
  }

  isVisible(f) {
    const z = this.zoom;
    return f >= z.center - z.span / 2 && f <= z.center + z.span / 2;
  }

  zoomAt(f, span) {
    this.zoom = { center: f, span: Math.max(0.02, Math.min(1, span)) };
  }

  zoomOut() {
    this.zoom = { center: 0.5, span: 1 };
  }

  // sharedMax: { commits, lines }, the weekly values (shared by both dials)
  // that put the hand at full length. budget: the ParticleBudget for bursts.
  update(dt, transport, sharedMax, budget) {
    const commits = this.store.commitsFor(this.year);
    const stats = this.store.weekStats(this.year);

    // Scrubbing backwards: reset fired state and clear bursts.
    if (transport.scrubbedBack) {
      this.fired.clear();
      for (const fw of this.fireworks) fw.release();
      this.fireworks = [];
      this.hand.resetTrail();
    }

    // Hand target from the current week's stats.
    const week = stats[transport.weekIndex()];
    this.hand.setTarget(week.count, week.lines, sharedMax.commits, sharedMax.lines);
    this.hand.update(dt);

    // Launch fireworks for commits the hand has passed.
    for (const c of commits) {
      if (c.fraction <= transport.dayFraction && !this.fired.has(c.hash)) {
        this.fired.add(c.hash);
        const a = this.screenAngle(c.fraction);
        const x = this.cx + cos(a) * this.radius;
        const y = this.cy + sin(a) * this.radius;
        this.fireworks.push(new Firework(x, y, c, budget));
      }
    }

    for (const fw of this.fireworks) fw.update(dt);
    this.fireworks = this.fireworks.filter((fw) => !fw.dead);
  }

  drawChrome() {
    push();
    noFill();
    stroke(255, 60);
    strokeWeight(1.5);
    circle(this.cx, this.cy, this.radius * 2);

    // 52 week ticks.
    for (let w = 0; w < 52; w++) {
      const a = -Math.PI / 2 + (w / 52) * TWO_PI;
      const r1 = this.radius * 0.97;
      const r2 = this.radius * (w % 4 === 0 ? 0.90 : 0.94);
      stroke(255, w % 4 === 0 ? 110 : 50);
      line(this.cx + cos(a) * r1, this.cy + sin(a) * r1,
           this.cx + cos(a) * r2, this.cy + sin(a) * r2);
    }

    // Month labels outside the rim.
    noStroke();
    fill(255, 160);
    textAlign(CENTER, CENTER);
    textSize(this.radius * 0.055);
    for (let m = 0; m < 12; m++) {
      const f = (Date.UTC(this.year, m, 1) - Date.UTC(this.year, 0, 1)) /
                (Date.UTC(this.year + 1, 0, 1) - Date.UTC(this.year, 0, 1));
      const a = this.screenAngle(f);
      if (!this.isVisible(f)) continue;
      const r = this.radius * 1.09;
      text(MONTH_NAMES[m], this.cx + cos(a) * r, this.cy + sin(a) * r);
    }

    pop();
  }

  // Semi-transparent black rounded box behind a text block, for readability
  // over the trail, fireworks and hand.
  drawLabelBg(cx, cy, w, h) {
    push();
    noStroke();
    fill(0, 0, 0, 90);
    rectMode(CENTER);
    rect(cx, cy, w, h, h * 0.25);
    pop();
  }

  // The week number, then the per-week commit counts, inside the clock face
  // below the hand's center:
  // human count in white, AI-assisted count in red, bot count in blue, and
  // below them the week's changed lines (insertions + deletions, all kinds).
  drawWeekCounts(transport) {
    const b = this.store.weekStats(this.year)[transport.weekIndex()];
    const human = b.count - b.ai - b.bot;
    const y = this.cy + this.radius * 0.34;
    const lineGap = this.radius * 0.08;
    const parts = [
      [`${human} human`, ...KIND_RGB.human, 220],
      [' · ', 255, 255, 255, 90],
      [`${b.ai} ai`, ...KIND_RGB.ai, 220],
      [' · ', 255, 255, 255, 90],
      [`${b.bot} bot`, ...KIND_RGB.bot, 220],
    ];
    push();
    textSize(this.radius * 0.055);
    textAlign(LEFT, CENTER);
    const totalW = parts.reduce((w, [t]) => w + textWidth(t), 0);
    const linesLabel = `${formatCount(b.lines)} lines changed`;
    const weekLabel = `week ${transport.weekIndex() + 1}`;
    const pad = this.radius * 0.04;
    const boxW = Math.max(totalW, textWidth(linesLabel), textWidth(weekLabel)) + pad * 2;
    // One box behind the three lines: week, counts, lines changed.
    this.drawLabelBg(this.cx, y, boxW, lineGap * 2 + this.radius * 0.055 + pad * 1.5);
    noStroke();
    fill(255, 255, 255, 190);
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    text(weekLabel, this.cx, y - lineGap);
    textStyle(NORMAL);
    textAlign(LEFT, CENTER);
    let x = this.cx - totalW / 2;
    for (const [t, r, g, bl, a] of parts) {
      fill(r, g, bl, a);
      text(t, x, y);
      x += textWidth(t);
    }
    fill(255, 255, 255, 150);
    textAlign(CENTER, CENTER);
    text(linesLabel, this.cx, y + lineGap);
    pop();
  }

  // The dial's year in big bold text, centered well above the hand's pivot
  // (the week counts sit below it).
  drawYear() {
    const y = this.cy - this.radius * 0.36;
    push();
    textStyle(BOLD);
    textSize(this.radius * 0.16);
    const label = String(this.year);
    const pad = this.radius * 0.04;
    this.drawLabelBg(this.cx, y, textWidth(label) + pad * 2, this.radius * 0.16 + pad);
    noStroke();
    fill(255, 255, 255, 220);
    textAlign(CENTER, CENTER);
    text(label, this.cx, y);
    pop();
  }

  // metric: 'commits' or 'lines', what the hand and its trail show.
  draw(transport, metric) {
    this.drawChrome();

    // Fireworks: small transparent circles with a colored border.
    drawParticles(this.fireworks);

    // Hand trail + hand.
    const maxR = this.radius * 0.85;
    this.hand.drawTrail(this.cx, this.cy, maxR, metric);
    this.hand.draw(this.cx, this.cy, transport.angle(), maxR, metric, color(255, 255, 255));

    // Labels last, on their semi-transparent backgrounds, so they stay readable.
    this.drawYear();
    this.drawWeekCounts(transport);
  }
}
