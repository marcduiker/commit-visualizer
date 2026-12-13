// Particle — one firework spark, plus a shared recycled pool so bursts at
// dapr/dapr scale don't allocate constantly.
//
// Ownership: a particle belongs to the Firework that obtained it until that
// Firework releases it. A particle never releases itself: it only goes
// inactive, and its Firework drops it and returns it to the pool. That way
// a recycled particle is never updated by two bursts, and never sits in the
// pool twice.

const PARTICLE_POOL = [];
const MAX_PARTICLES = 12000;

class Particle {
  constructor() {
    this.active = false;
  }

  // rgb: "r,g,b" string of the burst's kind color.
  reset(x, y, vx, vy, life, rgb, size, jitter) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.life = life; this.maxLife = life;
    this.rgb = rgb; this.size = size;
    this.jitter = jitter;
    this.active = true;
  }

  update(dt) {
    if (!this.active) return;
    if (this.jitter > 0 && Math.random() < this.jitter) {
      this.vx += (Math.random() - 0.5) * 60;
      this.vy += (Math.random() - 0.5) * 60;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= 0.985; // drag
    this.vy = this.vy * 0.985 + 25 * dt; // slight gravity
    this.life -= dt;
    if (this.life <= 0) this.active = false;
  }

}

// Draws every live particle of the given fireworks in a few canvas strokes
// instead of one push/stroke/circle per particle: particles are grouped by
// color and by fade level (FADE_LEVELS steps), and each group is one path.
// Each particle is a small circle, transparent fill, colored border (white =
// human commit, red = AI-assisted, blue = bot), shrinking as it fades.
const FADE_LEVELS = 8;
const PARTICLE_WEIGHT = 1.2;
// Diameter range in pixels at full life (was 4..9).
const PARTICLE_SIZE_MIN = 4.5;
const PARTICLE_SIZE_MAX = 6.5;
// Peak opacity of one particle; overlapping particles add up, so dense
// bursts read brighter than single sparks.
const PARTICLE_ALPHA = 0.5;

function drawParticles(fireworks) {
  const groups = new Map(); // "r,g,b|level" -> particles
  for (const fw of fireworks) {
    for (const p of fw.particles) {
      if (!p.active) continue;
      const fade = p.life / p.maxLife;
      const level = Math.max(1, Math.ceil(fade * FADE_LEVELS));
      const key = `${p.rgb}|${level}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(p);
    }
  }
  const ctx = drawingContext;
  ctx.save();
  ctx.lineWidth = PARTICLE_WEIGHT;
  for (const [key, ps] of groups) {
    const [rgb, level] = key.split('|');
    const fade = level / FADE_LEVELS;
    ctx.strokeStyle = `rgba(${rgb},${fade * PARTICLE_ALPHA})`;
    ctx.beginPath();
    for (const p of ps) {
      const r = (p.size * (0.4 + fade * 0.6)) / 2;
      ctx.moveTo(p.x + r, p.y);
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function obtainParticle() {
  if (PARTICLE_POOL.length > 0) return PARTICLE_POOL.pop();
  if (Particle.count >= MAX_PARTICLES) return null; // pool exhausted: skip
  const p = new Particle();
  Particle.count++;
  return p;
}

function releaseParticle(p) {
  p.active = false;
  PARTICLE_POOL.push(p);
}

Particle.count = 0;
