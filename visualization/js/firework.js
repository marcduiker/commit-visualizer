// Firework — a burst launched from the rim at a commit's angle. Owns the
// particles it spawns (from the shared pool) and its own fade-out.

class Firework {
  // size: particle count, from ParticleBudget.burstSize().
  constructor(x, y, commit, size) {
    this.x = x;
    this.y = y;
    this.commit = commit;
    this.particles = [];
    this.dead = false;

    // Border color by kind: white for human, red for AI-assisted, blue for bot
    // commits.
    const rgb = KIND_RGB[commit.kind].join(',');

    // Burst size comes from the budget (log of the changed lines, scaled to
    // the data's density); speed from the changed lines; AI bursts jitter.
    const count = size;
    const speed = constrain(60 + commit.magnitude * 0.15, 60, 320);
    for (let i = 0; i < count; i++) {
      const p = obtainParticle();
      if (!p) break;
      const a = random(TWO_PI);
      const sp = speed * random(0.4, 1);
      p.reset(
        x, y,
        cos(a) * sp, sin(a) * sp,
        random(PARTICLE_LIFE_MIN, PARTICLE_LIFE_MAX),
        rgb,
        random(PARTICLE_SIZE_MIN, PARTICLE_SIZE_MAX),
        commit.aiAssisted ? 0.3 : 0
      );
      this.particles.push(p);
    }
  }

  update(dt) {
    // Particles that faded out go back to the pool and leave this burst, so a
    // recycled particle is never also updated here.
    const alive = [];
    for (const p of this.particles) {
      p.update(dt);
      if (p.active) alive.push(p);
      else releaseParticle(p);
    }
    this.particles = alive;
    if (alive.length === 0) this.dead = true;
  }

  // Returns every particle this burst still holds to the pool (scrub back).
  release() {
    for (const p of this.particles) releaseParticle(p);
    this.particles = [];
    this.dead = true;
  }

}
