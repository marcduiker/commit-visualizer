// ParticleBudget — sizes the firework bursts to the data, so a single repo and
// a whole org both fit the particle pool without dropping bursts.
//
// For the two years on screen it estimates how many particles would be alive
// at each moment of playback at full burst size (log-scaled by the commit's
// changed lines, 10..120 particles). It then picks one scale factor that keeps
// the 99th percentile of that demand within the budget. Every burst on screen
// shares the factor, so a bigger change still means a bigger burst; only the
// overall density adapts. The factor is recomputed when the years or the
// playback speed change. Pure logic, no p5 dependencies.

const PARTICLE_LIFE_MIN = 0.8; // seconds, see Firework
const PARTICLE_LIFE_MAX = 2.2;
const BURST_MIN = 2;           // every commit stays visible
const DEMAND_BIN = 0.05;       // seconds per sample of the demand curve
const DEMAND_QUANTILE = 0.99;  // the rarest 1% of moments may overflow
const SECONDS_PER_YEAR = 60;   // playback length of a year at speed 1

// Unscaled burst size for a commit's changed lines.
function baseBurstSize(magnitude) {
  return Math.min(120, Math.max(10, 10 + Math.log10(magnitude + 1) * 30));
}

// Chance that a particle with a uniform random life is still alive at `age`.
function aliveChance(age) {
  if (age < PARTICLE_LIFE_MIN) return 1;
  if (age > PARTICLE_LIFE_MAX) return 0;
  return (PARTICLE_LIFE_MAX - age) / (PARTICLE_LIFE_MAX - PARTICLE_LIFE_MIN);
}

class ParticleBudget {
  constructor(store, budget) {
    this.store = store;
    this.budget = budget;
    this.scale = 1;
    this._key = null;
    this._series = new Map(); // year -> { base: Float64Array, bursts: Float64Array }
  }

  // Expected alive particles over a year's playback at speed 1, sampled every
  // DEMAND_BIN seconds: `base` at full burst size, `bursts` as burst count.
  series(year) {
    if (this._series.has(year)) return this._series.get(year);
    const n = Math.ceil((SECONDS_PER_YEAR + PARTICLE_LIFE_MAX) / DEMAND_BIN) + 1;
    const base = new Float64Array(n);
    const bursts = new Float64Array(n);
    for (const c of this.store.commitsFor(year)) {
      const t = c.fraction * SECONDS_PER_YEAR;
      const size = baseBurstSize(c.magnitude);
      for (let i = Math.ceil(t / DEMAND_BIN); i < n; i++) {
        const w = aliveChance(i * DEMAND_BIN - t);
        if (w === 0) break;
        base[i] += size * w;
        bursts[i] += w;
      }
    }
    const s = { base, bursts };
    this._series.set(year, s);
    return s;
  }

  // Recomputes the scale for these years at this speed multiplier (1 = one
  // year per minute). Faster playback packs more bursts into each second.
  update(years, speedMultiplier) {
    const speed = Math.max(0.05, speedMultiplier);
    const key = `${years.join(',')}|${speed.toFixed(2)}`;
    if (key === this._key) return this.scale;
    this._key = key;

    const parts = years.map((y) => this.series(y));
    const n = parts.length ? parts[0].base.length : 0;
    const base = new Float64Array(n);
    const bursts = new Float64Array(n);
    for (const p of parts) {
      for (let i = 0; i < n; i++) { base[i] += p.base[i]; bursts[i] += p.bursts[i]; }
    }
    // Demand at scale s is at most speed * (s * base + BURST_MIN * bursts).
    const demandAt = (s) => {
      const d = Array.from(base, (b, i) => speed * (s * b + BURST_MIN * bursts[i])).sort((a, b) => a - b);
      return d.length ? d[Math.floor((d.length - 1) * DEMAND_QUANTILE)] : 0;
    };
    if (demandAt(1) <= this.budget) {
      this.scale = 1;
    } else {
      let lo = 0, hi = 1;
      for (let k = 0; k < 20; k++) {
        const mid = (lo + hi) / 2;
        if (demandAt(mid) <= this.budget) lo = mid; else hi = mid;
      }
      this.scale = lo;
    }
    return this.scale;
  }

  burstSize(magnitude) {
    return Math.max(BURST_MIN, Math.round(baseBurstSize(magnitude) * this.scale));
  }
}
