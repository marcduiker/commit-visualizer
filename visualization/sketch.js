// Git Fireworks Clock — p5 entry point. Loads commits.json (produced by
// collector/collect-git-log.mjs), wires the classes, runs the frame loop.
//
// Serve over HTTP (loadJSON is blocked on file://), e.g. from the repo root:
//   python3 -m http.server 8000
//   open http://localhost:8000/visualization/
// Load another data file with ?data=<file>, relative to this folder.

// The repo being visualized, shown in the title for single-repo data (its
// commits.json only has the local folder name). Org-mode data (collector
// --org) names its org, and the title uses that instead.
const REPO_LABEL = 'dapr/dapr';

// What the data covers, for the title and the info panel.
function sourceLabel() {
  if (store && store.org) return `the ${store.org} org (${store.repoCount} repos)`;
  return REPO_LABEL;
}

let store;
let transport;
let compare;
let tooltip;
let rawData;
let dataError = null;
let scrub;           // position slider, follows the hands during playback
let scrubbing = false; // true while the user drags it

const dataParam = new URLSearchParams(location.search).get('data') || 'commits.json';

function preload() {
  try {
    rawData = loadJSON(dataParam);
  } catch (e) {
    dataError = String(e);
  }
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('monospace');

  if (!rawData) {
    store = new DataStore({ repo: dataParam, commits: [] });
  } else {
    store = new DataStore(rawData);
  }

  transport = new Transport();
  compare = new YearCompare(store, transport);
  compare.layout(windowWidth, windowHeight);
  tooltip = new Tooltip();

  // Transport controls (bottom center).
  const bar = createDiv('');
  bar.style('position', 'absolute');
  bar.style('bottom', '12px');
  bar.style('left', '50%');
  bar.style('transform', 'translateX(-50%)');
  bar.style('display', 'flex');
  bar.style('gap', '8px');
  bar.style('align-items', 'center');
  const mkBtn = (label, fn) => {
    const b = createButton(label);
    b.mousePressed(fn);
    b.addClass('ctl'); // colors and hover effect in index.html
    b.style('padding', '4px 12px');
    b.style('border-radius', '4px');
    bar.child(b);
    return b;
  };
  mkBtn('play/pause', () => transport.toggle());
  mkBtn('stop', () => { transport.stop(); });
  // Hand and trail: weekly commits (default) or weekly changed lines.
  const metricBtn = mkBtn('hand: commits', () => {
    metricBtn.html(`hand: ${compare.toggleMetric()}`);
  });
  scrub = createSlider(0, 1000, 0, 0);
  scrub.style('width', '220px');
  scrub.input(() => transport.seek(scrub.value() / 1000));
  scrub.elt.addEventListener('pointerdown', () => { scrubbing = true; });
  window.addEventListener('pointerup', () => { scrubbing = false; });
  bar.child(scrub);
  const speed = createSlider(10, 300, 100, 0);
  speed.style('width', '90px');
  speed.input(() => { transport.speed = speed.value() / 100 / 60; });
  bar.child(speed);

  createInfo();

  if (dataError || !rawData) {
    console.warn('Could not load', dataParam, dataError);
  }
}

// Info icon (top right) that opens a panel explaining what is shown.
function createInfo() {
  const btn = createButton('i');
  btn.attribute('title', 'What am I looking at?');
  btn.attribute('aria-label', 'What am I looking at?');
  btn.style('position', 'absolute');
  btn.style('top', '14px');
  btn.style('right', '16px');
  btn.style('width', '28px');
  btn.style('height', '28px');
  btn.style('border-radius', '50%');
  btn.addClass('ctl');
  btn.style('font', 'bold italic 15px Georgia, serif');
  btn.style('cursor', 'pointer');
  btn.style('z-index', '20');

  const panel = createDiv(`
    <h3 style="margin:0 0 8px">What am I looking at?</h3>
    <p>Each clock face is one year of <b>${sourceLabel()}</b>. The hand sweeps
    round the year week by week, and every commit bursts as a firework on
    the rim at the moment it was made.</p>
    <p><b>Commits</b>: the number of commits in a week. Every commit is one
    firework, so a week with 40 commits has 40 bursts.</p>
    <p><b>Commit kinds</b>:</p>
    <ul style="margin:0 0 8px;padding-left:18px">
      <li><span style="color:rgb(255,255,255)">human</span>: written by a person, with no sign of AI help.</li>
      <li><span style="color:rgb(255,60,60)">ai</span>: AI-assisted. The commit message has a trailer or footer
      naming an AI tool (for example <code>Co-authored-by: Copilot</code>), or the author is
      an AI coding agent.</li>
      <li><span style="color:rgb(80,160,255)">bot</span>: made by automation such as Dependabot or
      GitHub Actions.</li>
    </ul>
    <p><b>Lines changed</b>: insertions plus deletions across all files in the
    commits of a week, for all kinds together. The figure next to the year
    selector is the total for the year so far.</p>
    <p><b>Hand and inner trail</b>: their length shows the week's commits, or
    its changed lines when the <i>hand</i> button is set to lines. Both scale
    against a busy week of the two years on screen (the 95th percentile);
    busier weeks reach full length.</p>
    <p><b>Particles per firework</b>: 20 for every digit in the number of
    lines that commit changed (insertions + deletions):</p>
    <table style="margin:0 0 8px 12px;border-collapse:collapse">
      <tr><td>0–9 lines</td><td style="padding-left:16px">20</td></tr>
      <tr><td>10–99 lines</td><td style="padding-left:16px">40</td></tr>
      <tr><td>100–999 lines</td><td style="padding-left:16px">60</td></tr>
      <tr><td>1,000–9,999 lines</td><td style="padding-left:16px">80</td></tr>
      <tr><td>10,000+ lines</td><td style="padding-left:16px">100</td></tr>
    </table>
    <p>Bigger changes also make the particles fly faster.</p>
    <p><b>Particle life</b>: particles live 0.8–2.2 seconds, shortened when
    many commits overlap so busy data doesn't run out of particles. The counts
    above never change; busy data only makes the bursts fade sooner. Right now
    particles live <b id="info-life"></b>.</p>
  `);
  panel.style('position', 'absolute');
  panel.style('top', '50px');
  panel.style('right', '16px');
  panel.style('max-width', '380px');
  panel.style('max-height', 'calc(100vh - 120px)');
  panel.style('overflow-y', 'auto');
  panel.style('padding', '14px 16px');
  panel.style('background', 'rgba(0,0,0,0.88)');
  panel.style('border', '1px solid #444');
  panel.style('border-radius', '6px');
  panel.style('color', '#ddd');
  panel.style('font', '13px/1.45 monospace');
  panel.style('z-index', '20');
  panel.style('display', 'none');
  panel.mousePressed(() => false);

  btn.mousePressed(() => {
    const open = panel.style('display') !== 'none';
    if (!open) {
      // The life scale changes with the years and speed: show its value.
      const k = compare.budget.lifeScale;
      select('#info-life').html(k >= 1
        ? 'the full 0.8–2.2 s'
        : `${(0.8 * k).toFixed(2)}–${(2.2 * k).toFixed(2)} s (×${k.toFixed(2)})`);
    }
    panel.style('display', open ? 'none' : 'block');
  });
}

function draw() {
  background(16);

  // Title, top center.
  push();
  noStroke();
  fill(255, 220);
  textAlign(CENTER, CENTER);
  textSize(18);
  textStyle(BOLD);
  const what = compare.metric === 'lines' ? 'changed lines' : 'commits';
  const title = store.org
    ? `Weekly ${what} across ${sourceLabel()}`
    : `Weekly repo ${what} for ${REPO_LABEL}`;
  text(title, windowWidth / 2, 28);
  textStyle(NORMAL);
  pop();

  const dt = deltaTime / 1000;
  transport.update(dt);
  compare.update(dt);
  // Keep the position slider on the hands' progress, unless it is being dragged.
  if (!scrubbing) scrub.value(transport.dayFraction * 1000);
  compare.draw();

  if (!rawData) {
    push();
    fill(255, 120);
    textAlign(CENTER, CENTER);
    textSize(16);
    text(`No data loaded — expected ${dataParam} next to this sketch.\nRun: node collector/collect-git-log.mjs --repo <path> --out visualization/commits.json`,
      windowWidth / 2, windowHeight / 2);
    pop();
  }
}

function mouseMoved() {
  const c = compare.pickCommit(mouseX, mouseY);
  if (c) tooltip.show(c, mouseX, mouseY);
  else tooltip.hide();
}

function mousePressed() {
  const c = compare.pickCommit(mouseX, mouseY);
  if (c) tooltip.pin(c, mouseX, mouseY);
  else tooltip.unpin();
}

function keyPressed() {
  if (key === ' ') { transport.toggle(); return false; }
  if (key === 's') { saveCanvas('commit-visualizer', 'png'); }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  compare.layout(windowWidth, windowHeight);
}
