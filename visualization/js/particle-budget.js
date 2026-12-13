// ParticleBudget — burst sizes and particle lifetimes, fitted to the data so a
// single repo and a whole org both fit the particle pool.
//
// Burst size is a fixed rule that never changes with the data: 20 particles
// per digit of the commit's changed lines (1–9 lines: 20, 10–99: 40,
// 100–999: 60, 1,000–9,999: 80, 10,000+: 100).
//
// What adapts is how long particles live. For the two years on screen at the
// current playback speed, the budget estimates how many particles are alive at
// each moment and picks one life scale (at most 1) that keeps the 99th
// percentile of that within the budget. Busy data gives shorter-lived bursts,
// not smaller ones. The life scale is recomputed when the years or the speed
// change. Pure logic, no p5 dependencies.

const PARTICLE_LIFE_MIN = 0.8;  // seconds at life scale 1
const PARTICLE_LIFE_MAX = 2.2;
const PARTICLES_PER_DIGIT = 20;
const MAX_DIGITS = 5;           // 10,000+ lines: 100 particles
const LIFE_SCALE_MIN = 0.1;     // shortest lives: 0.08..0.22 s
const DEMAND_BIN = 0.05;        // seconds per sample of the demand curve
const DEMAND_QUANTILE = 0.99;   // the rarest 1% of moments may overflow
const SECONDS_PER_YEAR = 60;    // playback length of a year at speed 1

// Particles for a commit's changed lines: 20 per digit, 20..100.
function burstSizeFor(lines) {
  const digits = String(Math.max(0, Math.floor(lines))).length;
  return PARTICLES_PER_DIGIT * Math.min(digits, MAX_DIGITS);
}

// Chance that a particle is still alive at `age`, for a uniform random life
// between lo and hi seconds.
function aliveChance(age, lo, hi) {
  if (age < lo) return 1;
  if (age > hi) return 0;
  return (hi - age) / (hi - lo);
}

class ParticleBudget {
  constructor(store, budget) {
    this.store = store;
    this.budget = budget;
    this.lifeScale = 1;
    this._key = null;
  }

  // The particle demand at the 99th-percentile moment of playback for these
  // years, at this speed and life scale.
  demand(years, speed, lifeScale) {
    const lo = PARTICLE_LIFE_MIN * lifeScale;
    const hi = PARTICLE_LIFE_MAX * lifeScale;
    const duration = SECONDS_PER_YEAR / speed;
    const n = Math.ceil((duration + hi) / DEMAND_BIN) + 1;
    const alive = new Float64Array(n);
    for (const y of years) {
      for (const c of this.store.commitsFor(y)) {
        const t = c.fraction * duration;
        const size = burstSizeFor(c.magnitude);
        for (let i = Math.ceil(t / DEMAND_BIN); i < n; i++) {
          const w = aliveChance(i * DEMAND_BIN - t, lo, hi);
          if (w === 0) break;
          alive[i] += size * w;
        }
      }
    }
    alive.sort();
    return alive[Math.floor((n - 1) * DEMAND_QUANTILE)];
  }

  // Recomputes the life scale for these years at this speed multiplier
  // (1 = one year per minute).
  update(years, speedMultiplier) {
    const speed = Math.max(0.05, speedMultiplier);
    const key = `${years.join(',')}|${speed.toFixed(2)}`;
    if (key === this._key) return this.lifeScale;
    this._key = key;
    if (this.demand(years, speed, 1) <= this.budget) {
      this.lifeScale = 1;
      return 1;
    }
    let lo = LIFE_SCALE_MIN, hi = 1;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (this.demand(years, speed, mid) <= this.budget) lo = mid; else hi = mid;
    }
    this.lifeScale = lo;
    return lo;
  }

  burstSize(magnitude) {
    return burstSizeFor(magnitude);
  }

  // A random particle life in seconds, at the current life scale.
  particleLife() {
    return (PARTICLE_LIFE_MIN + Math.random() * (PARTICLE_LIFE_MAX - PARTICLE_LIFE_MIN)) * this.lifeScale;
  }
}
