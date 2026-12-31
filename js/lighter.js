// The lighter drawing for phones and slow computers, on top of Render3D. A frame's cost is mostly the number of separate things
// handed to the graphics card (tools/perf.js counts them), so that's what goes down here:
// - Shadows (every lite() device): each part of a bot or prop was drawn a second time, for its shadow. The parts that keep still
//   are baked together into a few shapes that only cast (bakeShadows): the same shadows for a fraction of the work.
// - Struggling devices only (tier, on Auto): what can't hold 45 frames a second even with fewer pixels sheds the small scenery and
//   the lamp glows round the arena, then settles on an even 30 frames a second. Nothing a match is played with ever goes.
Object.assign(Render3D, {
  // ---------- one shadow for many parts ----------
  // Bakes: { mesh, of (what it hangs on), parts: [{ o, rel (where it stood), from, n (its share of the index) }] }.
  * bakeShadows(m) {
    this.bakes = []; this.bakeAt = 0;
    if (!this.lite() || this.neon) return; // (the dark arena has no shadows)
    this.scene.updateMatrixWorld(true);
    const bots = this.sleds.map(s => s && s.g).filter(Boolean), field = this.backdrop && this.backdrop.group;
    const skip = new Set([...bots, ...this.bolts.map(b => b.g), ...this.crates.map(c => c.g), ...this.junk]);
    for (const g of bots) if (g.visible) yield* this.bake(g, null, true);
    if (field) { skip.add(field); if (!m.boss) yield* this.bake(field, null, false); } // (a boss's arena falls apart as you win: his keeps its own)
    yield* this.bake(this.root, skip, false);
  },
  * bake(of, skip, bot) {
    const groups = [[], []], inv = new THREE.Matrix4().copy(of.matrixWorld).invert();
    const go = o => { // (whatever's visible, casts, and is a plain solid thing)
      if (!o.visible || (skip && skip.has(o)) || (bot && /^(Shell|Engine)/.test(o.name))) return; // (a sled's middle stretches and its ends move out with Wide Sled)
      const mt = o.material, g = o.geometry;
      if (o.isMesh && o.castShadow && !o.isInstancedMesh && !o.isSkinnedMesh && !o.customDepthMaterial && !Array.isArray(mt) && mt.visible && !mt.alphaTest && !mt.transparent
        && g.attributes.position && !g.morphAttributes.position && !(g.attributes.position.version > 0) && g.drawRange.count === Infinity) groups[mt.side === THREE.DoubleSide ? 1 : 0].push(o);
      for (const c of o.children) go(c);
    };
    go(of);
    for (const [k, list] of groups.entries()) {
      if (list.length < 3) continue;
      const parts = [], pos = [], idx = [], v = new THREE.Vector3();
      for (const o of list) {
        const rel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), g = o.geometry, at = g.attributes.position, d = at.normalized ? { Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 }[(at.array || at.data.array).constructor.name] || 1 : 1;
        const base = pos.length / 3, from = idx.length, flip = rel.determinant() < 0, n = g.index ? g.index.count : at.count;
        for (let i = 0; i < at.count; i++) { v.set(at.getX(i) / d, at.getY(i) / d, at.getZ(i) / d).applyMatrix4(rel); pos.push(v.x, v.y, v.z); }
        for (let i = 0; i < n; i += 3) { const a = [0, 1, 2].map(j => base + (g.index ? g.index.getX(i + j) : i + j)); idx.push(a[0], a[flip ? 2 : 1], a[flip ? 1 : 2]); }
        parts.push({ o, rel, from, n });
        yield;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: k ? THREE.DoubleSide : THREE.FrontSide }));
      mesh.name = 'ShadowBake'; mesh.castShadow = true; mesh.frustumCulled = false;
      mesh.onBeforeRender = () => g.setDrawRange(0, 0); mesh.onAfterRender = () => g.setDrawRange(0, Infinity); // (nothing of it in the picture itself)
      of.add(mesh);
      for (const p of parts) p.o.castShadow = false;
      this.bakes.push({ mesh, of, parts, bot });
      yield;
    }
  },
  // A part that moves after all, or goes away, gets its own shadow back and leaves the shape. A share of them looked at each frame.
  tendBakes() {
    if (!this.bakes || !this.bakes.length) return;
    const M = this.bakeM || (this.bakeM = new THREE.Matrix4()), turn = this.bakeAt = (this.bakeAt + 1) % 6;
    for (const b of this.bakes) {
      const ix = b.mesh.geometry.index; let cut = false;
      for (let k = b.parts.length - 1; k >= 0; k--) {
        if (k % 6 !== turn) continue;
        const p = b.parts[k]; let gone = false;
        for (let o = p.o; o && o !== b.of; o = o.parent) if (!o.visible || (!o.parent && o !== this.scene)) { gone = true; break; }
        if (!gone && !b.bot) { // (a bot's own little moves don't show in its shadow)
          const e = M.multiplyMatrices(b.of.matrixWorld, p.rel).elements, w = p.o.matrixWorld.elements;
          for (let i = 0; i < 16 && !gone; i++) gone = Math.abs(e[i] - w[i]) > (i < 12 ? 0.02 * (Math.abs(e[i]) + 0.05) + 0.002 : 0.6);
        }
        if (!gone) continue;
        p.o.castShadow = true;
        ix.array.fill(0, p.from, p.from + p.n); cut = true;
        b.parts.splice(k, 1);
      }
      if (cut) ix.needsUpdate = true;
    }
  },

  // ---------- video memory ----------
  // A photo surface takes about 5 MB on the graphics card. A whole cup's worth is 250 MB, more than a cheap phone's browser may
  // have, so the ones the scene just built doesn't use come off it. (The downloads are kept: they go back on in a moment.)
  letGo(theme) {
    if (!this.lite()) return;
    const w = this.WORLDS[theme], names = new Set(w ? w[1] : []), worn = new Set();
    this.scene.traverse(o => { for (const mt of [].concat(o.material || [])) for (const k of ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'emissiveMap', 'alphaMap']) if (mt[k]) worn.add(mt[k]); });
    for (const [key, t] of Object.entries(this.surfaces || {})) {
      // (the arena's own are laid on by a shader of ours, untiled, which doesn't show in its materials)
      if (!worn.has(t) && !(/\|1\|1$/.test(key) && names.has(key.split(/_(?:diff|nor_gl)\|/)[0]))) { if (!t.fresh && !t.off) { t.dispose(); t.off = true; } }
      else if (t.off) { t.off = false; t.fresh = true; } // (put back on ahead of time, see prewarm)
    }
  },

  // ---------- a device that can't keep up ----------
  // 0: as set. 1: the lighter drawing, on a computer too. 2: no small scenery or glows, shadows every other frame. 3: and an even
  // 30 frames a second. Only on Auto. Remembered for three days, so the next visit starts where this one ended up.
  tierNow() {
    if (this.gfx() !== 'auto') return 0;
    if (this.tier === undefined) { const q = Save.data.tier; this.tier = q && Date.now() - q.at < 3 * 864e5 ? clamp(Math.floor(q.t) || 0, 0, 3) : 0; }
    return this.tier;
  },
  // Called once a second while a match is being played, with whether that second was slow and there were no pixels left to save.
  struggle(slow) {
    if (this.gfx() !== 'auto' || this.tierNow() >= 3) return;
    this.slowS = slow ? (this.slowS || 0) + 1 : Math.max(0, (this.slowS || 0) - 1);
    if (this.slowS < 4) return; // (four bad seconds, not one hiccup)
    this.slowS = 0;
    this.tier = this.fms > 32 ? 3 : Math.max(this.isPhone() ? 2 : 1, this.tier + 1); // (nowhere near: straight to the last)
    Save.data.tier = { t: this.tier, at: Date.now() };
    Save.write();
    this.thinned = null;
    this.fms = 0;
  },
  // Out with the small things round the arena (never on it): put on a layer the camera doesn't see.
  thin() {
    const on = this.tierNow() >= 2, bd = this.backdrop;
    this.renderer.shadowMap.autoUpdate = !on;
    if (on) this.renderer.shadowMap.needsUpdate = (this.oddFrame = !this.oddFrame);
    if (!on || !bd || this.thinned === bd) return;
    this.thinned = bd;
    const s = new THREE.Vector3(), c = new THREE.Vector3(), edge = ARENA.S / 2 + 60;
    bd.group.traverse(o => {
      if (o.name === 'ShadowBake' || !o.material) return;
      o.getWorldPosition(c);
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) < edge) return;
      let small = o.isSprite || o.isPoints;
      if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const b = o.geometry.boundingSphere, k = o.getWorldScale(s);
        small = b.radius * Math.max(k.x, k.y, k.z) < 26;
      }
      if (small) o.layers.set(this.THINNED);
    });
  },
  THINNED: 21,
});
