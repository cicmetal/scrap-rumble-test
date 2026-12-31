// The Junk King's castle (stage 10), on top of Render3D, after arenas.js (it's put together with the homes' kit): the courtyard of a
// stronghold built from stone and everything he ever crushed (tools/blender/castle.py). Crushed cars for battlements, old tanks for towers
// with crowns on, a great furnace behind the throne, a crane and a car crusher at work, drums of fire, his banners, traffic lights that
// show the phase. The storm over it (epicAtmosphere, render3d.js) tints its fires and windows through C.tint; once he has fallen the
// banners take the winner's colour.
Object.assign(Render3D, {
  // ---------- drawn stone: flagstones for the yard, dressed blocks for the walls, cut out of the photo of rock ----------
  stoneSurface(kind) {
    const key = 'stone_' + kind; if (this[key]) return this[key];
    const mk = n => { const c = document.createElement('canvas'); c.width = c.height = n; const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; this.sharedMaps.add(t); return t; };
    const s = this[key] = { map: mk(1024), normalMap: mk(512), kind, done: false }; this.paintStone(s); return s;
  },
  paintStone(s) { // (once the photo's in; plain grey till then)
    const N = 1024, M = 512, c = s.map.image, g = c.getContext('2d'), photo = this.surface('rock_face_03').map.image, ok = photo && photo.complete !== false && photo.width; if (s.done) return;
    const hc = document.createElement('canvas'); hc.width = hc.height = M; const h = hc.getContext('2d'), rnd = this.seeded(s.kind === 'flags' ? 611 : 907); s.done = !!ok;
    g.fillStyle = s.kind === 'flags' ? '#4b4552' : '#57505f'; g.fillRect(0, 0, N, N); h.fillStyle = '#000'; h.fillRect(0, 0, M, M);
    const rects = [];
    if (s.kind === 'flags') { // big slabs of a few sizes, laid without a pattern
      const n = 8, u = N / n, used = Array.from({ length: n }, () => Array(n).fill(false));
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (used[j][i]) continue; const free = (a, b) => { for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) if (used[(j + y) % n][(i + x) % n]) return false; return true; }; const [w, d] = [[2, 2], [2, 1], [1, 2], [2, 2], [1, 1]].sort(() => rnd() - 0.5).find(([a, b]) => free(a, b)) || [1, 1]; for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) used[(j + y) % n][(i + x) % n] = true; rects.push([i * u, j * u, w * u, d * u]); }
    } else for (let j = 0; j < 6; j++) { const H = N / 6; let x = (j % 2) * 95 + rnd() * 30, end = x + N; while (x < end - 60) { let w = 150 + rnd() * 130; if (end - x - w < 120) w = end - x; rects.push([x, j * H, w, H]); x += w; } }
    for (const [x0, y0, w, d] of rects) {
      const l = 0.8 + rnd() * 0.36, warm = rnd(), j = () => (rnd() - 0.5) * 9, gap = 6, P = [[x0 + gap + j(), y0 + gap + j()], [x0 + w / 2 + j(), y0 + gap + j() * 0.7], [x0 + w - gap + j(), y0 + gap + j()], [x0 + w - gap + j() * 0.7, y0 + d / 2 + j()], [x0 + w - gap + j(), y0 + d - gap + j()], [x0 + w / 2 + j(), y0 + d - gap + j() * 0.7], [x0 + gap + j(), y0 + d - gap + j()], [x0 + gap + j() * 0.7, y0 + d / 2 + j()]];
      const turn = Math.floor(rnd() * 4) * Math.PI / 2, ox = rnd() * 400, oy = rnd() * 400, chip = rnd() < 0.3 ? Math.floor(rnd() * 4) * 2 : -1, tone = 118 + rnd() * 34, crack = rnd() < 0.28 ? [rnd(), rnd()] : null;
      for (const dx of [0, -N, N]) for (const dy of [0, -N]) {
        if (x0 + dx > N || x0 + w + dx < 0 || y0 + dy > N || y0 + d + dy < 0) continue;
        const path = (q, k, e) => { q.beginPath(); P.forEach(([x, y], n) => { const cx = x0 + w / 2, cy = y0 + d / 2, f = n === chip ? 0.8 : 1; const X = (cx + (x - cx) * f * (1 - e / w) + dx) * k, Y = (cy + (y - cy) * f * (1 - e / d) + dy) * k; n ? q.lineTo(X, Y) : q.moveTo(X, Y); }); q.closePath(); };
        g.save(); path(g, 1, 0); g.clip(); g.translate(x0 + w / 2 + dx, y0 + d / 2 + dy); g.rotate(turn); const R = Math.max(w, d) * 1.45; if (ok) g.drawImage(photo, ox, oy, 560, 560, -R / 2, -R / 2, R, R); else { g.fillStyle = '#9a94a0'; g.fillRect(-R, -R, 2 * R, 2 * R); }
        g.rotate(-turn); g.globalCompositeOperation = 'overlay'; g.fillStyle = `rgba(${warm > 0.5 ? '190,170,160' : '150,150,185'},0.4)`; g.fillRect(-w, -d, 2 * w, 2 * d); g.globalCompositeOperation = 'source-over'; g.fillStyle = l > 1 ? `rgba(255,255,255,${(l - 1) * 0.6})` : `rgba(10,6,16,${(1 - l) * 1.1})`; g.fillRect(-w, -d, 2 * w, 2 * d); g.restore();
        g.save(); path(g, 1, 0); g.clip(); path(g, 1, 0); g.strokeStyle = 'rgba(16,10,24,.5)'; g.lineWidth = 15; g.stroke(); path(g, 1, 9); g.strokeStyle = 'rgba(255,250,240,.13)'; g.lineWidth = 4; g.stroke();
        if (crack) { g.strokeStyle = 'rgba(12,8,18,.75)'; g.lineWidth = 2.4; g.beginPath(); let a = x0 + dx + w * crack[0], b = y0 + dy; g.moveTo(a, b); for (let q = 1; q <= 5; q++) { a += (hash(x0 + q) - 0.5) * w * 0.32; b += d / 5; g.lineTo(a, b); } g.stroke(); } g.restore();
        for (let q = 0; q < 6; q++) { path(h, M / N, q * 4); const v = Math.round(tone * (q + 1) / 6); h.fillStyle = `rgb(${v},${v},${v})`; h.fill(); }
      }
    }
    // the normal map, out of the slabs' heights and the photo's grain
    if (ok) { h.globalAlpha = 0.3; h.globalCompositeOperation = 'overlay'; h.drawImage(c, 0, 0, M, M); h.globalAlpha = 1; h.globalCompositeOperation = 'source-over'; }
    const D = h.getImageData(0, 0, M, M).data, o = s.normalMap.image.getContext('2d'), im = o.createImageData(M, M), at = (x, y) => D[(((y + M) % M) * M + (x + M) % M) * 4];
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { const k = (y * M + x) * 4; im.data[k] = clamp(128 + (at(x - 1, y) - at(x + 1, y)) * 1.5, 0, 255); im.data[k + 1] = clamp(128 + (at(x, y + 1) - at(x, y - 1)) * 1.5, 0, 255); im.data[k + 2] = 255; im.data[k + 3] = 255; }
    o.putImageData(im, 0, 0); s.map.needsUpdate = s.normalMap.needsUpdate = true;
  },
  // His colours: velvet sewn from strips, a gold crown, a ragged hem; the carpet: worn red, gold edges, crowns down the middle.
  castleBanner() {
    return this.canvasTex('kingBanner', 256, 512, (g, w, h, rnd) => {
      g.fillStyle = '#5c2a9c'; g.fillRect(0, 0, w, h); for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? 'rgba(20,4,40,.16)' : 'rgba(200,150,255,.1)'; g.fillRect(k * w / 4, 0, w / 4, h); }
      for (let k = 0; k < 260; k++) { const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 30, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rnd() < 0.6 ? '14,2,30' : '210,170,255'},${0.05 + rnd() * 0.07})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
      g.strokeStyle = '#d8a43a'; g.lineWidth = 12; g.strokeRect(10, 10, w - 20, h + 40); g.strokeStyle = '#7a5410'; g.lineWidth = 2; g.strokeRect(18, 18, w - 36, h + 40);
      g.save(); g.translate(w / 2, 205); g.fillStyle = '#efbe4c'; g.strokeStyle = '#8a5e14'; g.lineWidth = 5; g.beginPath(); for (const [k, [x, y]] of [[-62, 44], [62, 44], [76, -42], [34, 0], [0, -64], [-34, 0], [-76, -42]].entries()) g[k ? 'lineTo' : 'moveTo'](x, y); g.closePath(); g.fill(); g.stroke(); for (const [x, y] of [[-76, -46], [0, -70], [76, -46]]) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); g.stroke(); } g.fillStyle = '#b0243c'; for (const x of [-34, 0, 34]) { g.beginPath(); g.arc(x, 26, 8, 0, 7); g.fill(); } g.restore();
      g.fillStyle = '#efbe4c'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(w / 2 - 40, 318 + k * 34); g.lineTo(w / 2, 300 + k * 34); g.lineTo(w / 2 + 40, 318 + k * 34); g.lineTo(w / 2 + 40, 328 + k * 34); g.lineTo(w / 2, 310 + k * 34); g.lineTo(w / 2 - 40, 328 + k * 34); g.fill(); }
      const patch = (x, y, a, b, r, c) => { g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = c; g.fillRect(-a / 2, -b / 2, a, b); g.strokeStyle = '#ead6a4'; g.lineWidth = 3; g.setLineDash([8, 6]); g.strokeRect(-a / 2 + 4, -b / 2 + 4, a - 8, b - 8); g.restore(); }; patch(58, 418, 52, 46, 0.14, '#8a2140'); patch(206, 92, 40, 48, -0.12, '#3a2a6e');
      g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h - 70); for (let x = 0; x <= w; x += 16) g.lineTo(x, h - 70 + 62 * (1 - Math.abs(x / w * 2 - 1)) - rnd() * 14); g.lineTo(w, h); g.fill(); for (const [x, y, r] of [[44, 330, 9], [214, 372, 12]]) { g.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * 6.283, q = r * (0.7 + rnd() * 0.5); g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); } g.globalCompositeOperation = 'source-over';
    });
  },
  castleCarpet() {
    const t = this.canvasTex('kingCarpet', 256, 512, (g, w, h, rnd) => {
      g.fillStyle = '#8c1c34'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(${y % 8 ? '30,2,10' : '255,140,150'},.07)`; g.fillRect(0, y, w, 2); }
      for (const [x, b, c] of [[0, 14, '#5a0e20'], [14, 12, '#d8a43a'], [30, 4, '#d8a43a']]) { g.fillStyle = c; g.fillRect(x, 0, b, h); g.fillRect(w - x - b, 0, b, h); }
      for (const y of [128, 384]) { g.save(); g.translate(w / 2, y); g.scale(0.62, 0.62); g.fillStyle = '#d8a43a'; g.beginPath(); for (const [k, [x, z]] of [[-62, 44], [62, 44], [76, -42], [34, 0], [0, -64], [-34, 0], [-76, -42]].entries()) g[k ? 'lineTo' : 'moveTo'](x, z); g.fill(); g.restore(); } for (const y of [0, 256, 512]) { g.fillStyle = '#d8a43a'; g.save(); g.translate(w / 2, y); g.rotate(Math.PI / 4); g.fillRect(-13, -13, 26, 26); g.restore(); }
      for (let k = 0; k < 420; k++) { const x = rnd() * w, y = rnd() * h, r = 5 + rnd() * 34, a = 0.05 + rnd() * 0.09, c = rnd() < 0.7 ? '24,10,16' : '190,150,130'; for (const q of [0, -h, h]) { const G = g.createRadialGradient(x, y + q, 0, x, y + q, r); G.addColorStop(0, `rgba(${c},${a})`); G.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = G; g.fillRect(x - r, y + q - r, 2 * r, 2 * r); } }
    }); return t;
  },
  // Cloth hanging from its top edge: one mesh for all the banners (each a matrix: where it hangs, how big).
  castleCloth(C, group, list) {
    const U = C.cloth = { uT: { value: 0 }, uWind: { value: 0.5 }, uWin: { value: 0 }, uCol: { value: new THREE.Color('#ffffff') } }, tex = this.castleBanner();
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.14 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform float uT, uWind;
        vec3 hang(vec2 q, float s) { float v = 1.0 - q.y, x = q.x - 0.5, w = v * v * (0.4 + 0.6 * v), a = uT * (1.5 + 1.6 * uWind) + s; // (still at the pole, freest at the hem; only ever out from the wall)
          float g = 0.5 + 0.5 * sin(a * 0.6) + 0.35 * sin(a * 1.7 + x * 2.0), z = w * uWind * (0.13 + 0.22 * g) + v * (0.02 + 0.03 * uWind) * sin(x * 9.0 + v * 7.0 - a * 2.6) + 0.018 * v * sin(x * 20.0 + s) + 0.03 * v;
          return vec3(x * (1.0 - 0.05 * v) + 0.05 * w * uWind * sin(a * 0.9), -v * (1.0 - 0.18 * w * uWind * g) , max(z, 0.004)); }
        ` + sh.vertexShader.replace('#include <beginnormal_vertex>', `
          float sd = 0.0;
          #ifdef USE_INSTANCING
            sd = instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.017;
          #endif
          vec3 hP = hang(uv, sd); vec3 objectNormal = normalize(cross(hang(uv + vec2(0.01, 0.0), sd) - hP, hang(uv + vec2(0.0, 0.01), sd) - hP));`).replace('#include <begin_vertex>', 'vec3 transformed = hP;');
      sh.fragmentShader = 'uniform float uWin; uniform vec3 uCol;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float gold = smoothstep(0.02, 0.2, diffuseColor.r - diffuseColor.b); vec3 dyed = uCol * (0.35 + 1.5 * dot(diffuseColor.rgb, vec3(0.33))); diffuseColor.rgb = mix(diffuseColor.rgb, dyed, uWin * (1.0 - gold));');
    };
    m.customProgramCacheKey = () => 'kingcloth'; const o = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 10, 18), m, list.length); list.forEach((q, k) => o.setMatrixAt(k, new THREE.Matrix4().compose(new THREE.Vector3(q.x, q.y, q.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), q.a), new THREE.Vector3(q.w, q.h, q.h * 0.55)))); o.frustumCulled = false; group.add(o);
  },
  // Real fire: two cards of it, always facing the camera, and its glow. C.hue: its three colours, shared (the storm changes them).
  castleFire(C, parent, x, y, z, r, seed, glow = 3.4) {
    const frag = `uniform float uK, uS; uniform vec3 uLo, uMid, uHi; varying vec2 vP; uniform float uT; void main() {
      float y = vP.y * 0.5 + 0.5, x = vP.x + 0.15 * sin(uT * 2.7 + uS * 7.0 + y * 3.0) * y, n = fbm(vec3(x * 2.4 + uS * 9.0, y * 2.1 - uT * 1.55, uT * 0.4 + uS * 3.0));
      float b = (1.0 - y * (1.6 - 0.6 * uK)) - abs(x) * (1.05 + 1.7 * y) + (n - 0.5) * (0.65 + 1.35 * y), f = smoothstep(0.02, 0.4, b) * smoothstep(0.0, 0.1, y);
      vec3 c = mix(uLo, uMid, smoothstep(0.1, 0.45, f * (0.55 + b * 0.7))); c = mix(c, uHi, smoothstep(0.42, 0.95, b)); gl_FragColor = vec4(c, f * min(1.0, uK * 1.6)); }`;
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); const H = C.hue;
    const cards = [0, 1].map(k => { const c = this.sunCard('FxCastleFire', frag, { uK: { value: 0.9 }, uS: { value: seed + k * 0.43 }, uLo: H.lo, uMid: H.mid, uHi: H.hi }, 3); c.position.set(k ? r * 0.25 : -r * 0.12, r * (k ? 0.45 : 0.62), k ? 3 : 0); c.visible = true; g.add(c); return { U: c.material.uniforms, r: r * (k ? 0.7 : 1) }; });
    const h = this.halo('#ffa040', r * glow); h.position.y = r * 0.6; g.add(h); C.fires.push({ cards, h, r, glow, k: seed }); return g;
  },

  // ---------- the courtyard ----------
  buildScrapcastle(bd, group) {
    const K = this.homeKit(bd, group, { sky: '#ffe6cc', ground: '#7a5a48', sun: '#ffd29a', fog: [2600, 7600], seed: 5150 }), { C, V, G, own } = K, turn = Math.PI / 2;
    this.scene.fog.color.set('#e8a878'); // (its light: epicAtmosphere) this.camera.far = 8000; this.camera.updateProjectionMatrix();
    for (const k of ['flags', 'ashlar']) this.paintStone(this.stoneSurface(k));
    Object.assign(C, { fires: [], hue: { lo: { value: new THREE.Color('#e0340a') }, mid: { value: new THREE.Color('#ff8a1c') }, hi: { value: new THREE.Color('#fff0b0') } }, crash: 0, wild: 0, win: 0 });
    // the yard: flagstones, a raised foot round the arena, the carpet in from the gate
    const size = 5200, st = this.stoneSurface('flags'), map = st.map.clone(), nor = st.normalMap.clone(); for (const t of [map, nor]) { t.needsUpdate = true; t.repeat.set(size / 660, size / 660); }
    const yard = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ color: '#988a86', map, normalMap: nor, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.78, metalness: 0.02 })); yard.rotation.x = -turn; yard.position.set(0, G - 2, 300); yard.receiveShadow = true; yard.userData.low = true; group.add(yard);
    const full = ARENA.S + 32, as = this.stoneSurface('ashlar'); for (const [w, h, y] of [[full + 200, 26, G + 13], [full + 110, 24, G + 38]]) { const b = box3(w, h, w, mat3('#b4a8a4', { roughness: 0.85, metalness: 0, map: as.map, normalMap: as.normalMap })); b.position.y = y; worldUV(b, 420); group.add(b); }
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(250, 1960, 6, 60), new THREE.MeshStandardMaterial({ map: this.castleCarpet(), roughness: 0.95, metalness: 0 })); { const P = carpet.geometry.attributes.position, uv = carpet.geometry.attributes.uv; for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k); P.setZ(k, 1.5 + 1.6 * Math.sin(y * 0.021 + x * 0.01) + 1.1 * Math.sin(y * 0.057)); uv.setY(k, uv.getY(k) * 1960 / 500); } carpet.geometry.computeVertexNormals(); } carpet.rotation.x = -turn; carpet.position.set(0, G + 1.5, full / 2 + 100 + 980); carpet.receiveShadow = true; carpet.userData.low = true; group.add(carpet);
    // the last of the sunset behind the walls
    const glow = this.halo('#ffb07a', 5200); glow.material.fog = false; glow.material.opacity = 0.55; glow.position.set(-600, 300, -6200); group.add(glow); bd.sunGlow = glow; bd.towers = [];
    if (!this.models.castle) return;
    // ---- walls, towers, the gate, the furnace behind the throne
    const back = -1270, side = 1650, front = 1230, wall = (x, z, a, s = 1) => K.put('KcWall', x, z, s, a, G, 0), hung = [];
    wall(-1230, back, 0); wall(1230, back, 0); for (const s of [-1, 1]) { for (const z of [-850, -50, 750]) wall(s * side, z, -s * turn); wall(s * 1085, front + 40, Math.PI, 1.25); }
    const tower = (n, x, z, s, H) => { K.put(n, x, z, s, x * 0.7, G, 0); bd.towers.push(V(x, G + (H + 2.3) * 100 * s, z)); this.castleFire(C, group, x, G + (H + 2.15) * 100 * s, z, 105 * s, x * 0.013, 2.6); };
    C.ruin = []; for (const s of [-1, 1]) C.ruin.push(this.breakTower(C, group, own('KcTower', s * 690, G, back - 90, 1.12, s * 483), s, bd)); // (the two behind him break off, one with each new phase)
    for (const s of [-1, 1]) { tower('KcTower2', s * side, back, 1.12, 7.6); tower('KcTower2', s * side, front + 60, 1, 7.6); }
    own('KcGate', 0, G, front + 40, 1, Math.PI); own('KcFurnace', 0, G, back - 20); for (const s of [-1, 1]) { this.castleFire(C, group, s * 295, G + 845, back + 70, 52, s * 0.7, 2.8); this.castleFire(C, group, s * 390, G + 765, back + 70, 52, s * 1.9, 2.8); }
    const cog = new THREE.Group(); cog.position.set(0, G + 310, back + 137); cog.rotation.x = turn; group.add(cog); C.cog = own('KcCog', 0, 0, 0, 0.97, 0, cog); this.rideSurface(C.cog);
    C.door = new THREE.Mesh(new THREE.CircleGeometry(203, 44), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uHeat: { value: 0.3 } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy / 203.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float uT, uHeat; varying vec2 vP;\n' + this.SUN_NOISE + `void main() { float r = length(vP), n = fbm(vec3(vP.x * 2.6, vP.y * 2.0 - uT * 0.75, uT * 0.22)), m = fbm(vec3(vP * 5.0 + n * 2.0, uT * 0.5));
      float h = clamp((n * 0.75 + m * 0.4 - 0.36 + 0.24 * uHeat) * 1.6 + (0.25 - 0.45 * r - 0.25 * vP.y) * (0.4 + uHeat), 0.0, 1.25) * (0.25 + 0.85 * min(1.0, uHeat)); vec3 c = mix(vec3(0.06, 0.02, 0.1), vec3(0.4, 0.08, 0.82), smoothstep(0.03, 0.34, h)); c = mix(c, vec3(0.84, 0.4, 1.0), smoothstep(0.3, 0.68, h)); c = mix(c, vec3(1.0, 0.92, 1.0), smoothstep(0.7, 1.15, h)); gl_FragColor = vec4(c, 1.0); }` })); C.door.position.set(0, G + 310, back - 20 + 105 + 11); group.add(C.door); C.doorGlow = this.halo('#9a4cff', 900); C.doorGlow.position.set(0, G + 310, back + 200); group.add(C.doorGlow);
    // ---- at work on either side: the crane, sorting bales; the crusher, with a car that won't stay flat
    own('KcCrane', -900, G, -540, 1, 0.3); const jib = C.jib = own('KcJib', -900, G + 460, -540); this.rideSurface(jib); C.claw = new THREE.Group(); group.add(C.claw); this.rideSurface(own('KcClaw', 0, 0, 0, 1, 0, C.claw)); this.rideSurface(own('KcBale', 0, 0, 0, 1, 0, C.claw)); K.take(-900, -540, 330);
    const pa = -0.42, press = C.press = new THREE.Group(); press.position.set(905, G, -500); press.rotation.y = pa; group.add(press); own('KcPress', 0, 0, 0, 1, 0, press); C.ram = own('KcRam', 0, 195, 0, 1, 0, press); this.rideSurface(C.ram); C.victim = own('KcVictim', 0, 40, 0, 1, 0, press); this.rideSurface(C.victim); C.vy = C.victim.scale.y; K.take(905, -500, 260);
    // ---- heaps of what's waiting, wrecks, tyres
    K.put('KcHeap1', -1190, 150, 1, 0.5, G, 240); K.put('KcHeap1', 1200, 190, 1.05, 2.7, G, 250); K.put('KcHeap1', -1080, 900, 0.95, 4.2, G, 230); K.put('KcHeap1', 1290, -900, 0.9, 5.2, G, 220);
    K.put('KcCar0', -760, 390, 1.05, 0.75, G, 130); K.put('KcCar1', 800, 330, 1.05, -0.6, G, 130); K.put('KcCar2', -1290, -760, 1.05, 2.1, G, 130); K.put('KcCar2', 1010, 760, 1.05, -2.2, G, 130); K.put('KcTyres', 620, 60, 1, 0.4, G, 90); K.put('KcTyres', -610, -80, 1, 2.6, G, 90); K.put('KcTyres', 1080, -190, 1, 4.4, G, 90);
    // ---- drums of fire, the traffic lights, the banners
    for (const [x, z] of [[-600, -770], [600, -770], [-620, 200], [650, 470], [-1000, 560], [1290, 560]]) { K.put('KcBrazier', x, z, 1, x, G, 70); this.castleFire(C, group, x, G + 186, z, 56, x * 0.017 + z * 0.01); }
    for (const s of [-1, 1]) K.put('KcSignal', s * 655, -300, 1, -s * 0.35, G, 60);
    for (const [x, z, a] of [[-1010, -930, 0.2], [1010, -930, -0.2], [-1330, -330, 0.7], [1370, -390, -0.7]]) { K.put('KcMast', x, z, 1.1, a, G, 70); hung.push({ x: x + Math.sin(a) * 14, y: G + 498, z: z + Math.cos(a) * 14, a, w: 170, h: 345 }); }
    const face = 90; for (const x of [-1230, 1230]) for (const d of [-170, 170]) hung.push({ x: x + d, y: G + 392, z: back + face, a: 0, w: 150, h: 300 }); for (const s of [-1, 1]) for (const z of [-850, -50, 750]) for (const d of [-170, 170]) hung.push({ x: s * (side - face), y: G + 392, z: z + d, a: -s * turn, w: 150, h: 300 });
    this.castleCloth(C, group, hung);
    this.castleRubble(C, group, G);
    for (const [x, z, y, n] of [[-690, back - 90, 1250, 4], [690, back - 90, 1250, 4], [905 - 60, -500, 480, 3]]) K.smoke(x, G + y, z, n > 3 ? 190 : 80, '#5a4a6a', n > 3 ? 620 : 260, n, n > 3 ? 90 : 34);
    K.done();
    // the corner turrets' drums (m.pillars): lit once the pillars are up (updateScrapcastle)
    const mats = C.sig = {}; group.traverse(n => { if (n.isMesh && /^KcSig[RYG]$/.test(n.material.name)) mats[n.material.name[5]] = n.material; });
    // the storm's colours (epicAtmosphere): the fires' and the windows'
    const orange = ['#e0340a', '#ff8a1c', '#fff0b0'], bright = ['#e8480a', '#ffa026', '#fff4c0'], red = ['#b01004', '#ff4a14', '#ffd890'], lamps = {}; this.models.castle.traverse(n => { if (n.isMesh && /^Kc(Glow|Window)$/.test(n.material.name)) lamps[n.material.name] = n.material; });
    C.tint = (level, fire, win) => { const i = Math.min(1, Math.floor(level)), f = level - i, S = [orange, bright, red]; ['lo', 'mid', 'hi'].forEach((k, n) => C.hue[k].value.set(S[i][n]).lerp(new THREE.Color(S[i + 1][n]), f)); for (const q of C.fires) q.h.material.color.copy(fire); if (lamps.KcGlow) { const e = fire.clone(); e.r *= 0.95; e.g *= 0.5; e.b *= fire.b > 0.5 ? 0.9 : 0.4; lamps.KcGlow.color.copy(e).multiplyScalar(0.5); lamps.KcGlow.emissive.copy(e); lamps.KcGlow.emissiveIntensity = 0.75; } if (lamps.KcWindow) { lamps.KcWindow.color.copy(win); lamps.KcWindow.emissive.copy(win); } };
    C.tint(0, new THREE.Color('#ffa040'), new THREE.Color('#ffcf6a'));
  },

  // ---------- the castle falls apart ----------
  // The top of one of the towers behind the throne, cut off where two of its tanks meet, so it can topple outward onto the wall.
  breakTower(C, group, o, side, bd) {
    const cut = 560 * 1.12, top = new THREE.Group(); o.updateMatrixWorld(true); top.position.copy(o.position); top.position.y += cut; top.position.x += side * 215; group.add(top); top.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(top.matrixWorld).invert(), v = new THREE.Vector3(), base = o.getWorldPosition(new THREE.Vector3()).y + cut;
    o.traverse(n => {
      if (!n.isMesh) return; const g = floatGeometry(n.geometry), P = g.attributes.position, up = new Uint8Array(P.count), ix = g.index ? g.index.array : Array.from({ length: P.count }, (_, k) => k), hi = [], lo = [];
      for (let k = 0; k < P.count; k++) up[k] = v.fromBufferAttribute(P, k).applyMatrix4(n.matrixWorld).y > base - 4 ? 1 : 0;
      for (let k = 0; k < ix.length; k += 3) (up[ix[k]] + up[ix[k + 1]] + up[ix[k + 2]] > 1 ? hi : lo).push(ix[k], ix[k + 1], ix[k + 2]);
      if (!hi.length) return; const t = g.clone(); t.setIndex(hi); t.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld)); g.setIndex(lo); g.computeBoundingSphere(); t.computeBoundingSphere();
      n.geometry = g; n.userData.ownGeo = true; const q = new THREE.Mesh(t, n.material); q.castShadow = q.receiveShadow = true; top.add(q);
    });
    this.castleFire(C, top, -side * 215, (9.4 - 5.6 + 2.15) * 112, 0, 118, side * 9, 2.6); bd.towers.push(new THREE.Vector3(o.position.x, o.position.y + 1300, o.position.z));
    return { top, side, x: top.position.x, y: top.position.y, a: 0, v: 0, on: false, hits: 0, at: new THREE.Object3D() };
  },
  // Blocks of masonry that come down round the arena as he rages (where: x, z, size), and the cracks his fire opens in the floor.
  RUBBLE: [[-556, -196, 62], [548, -150, 70], [-700, -330, 84], [712, -420, 78], [-566, 74, 50], [742, 190, 72], [560, 300, 56], [-742, 60, 66], [-545, 330, 58], [-840, -160, 90], [850, -230, 88], [-600, -500, 66], [610, -560, 74], [-760, 540, 80]],
  castleRubble(C, group, G) {
    const geo = new THREE.BoxGeometry(1, 0.72, 0.86, 3, 2, 3), P = geo.attributes.position; for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k), z = P.getZ(k), e = 1 - 0.2 * hash(Math.round(x * 9) * 3.1 + Math.round(y * 9) * 7.7 + Math.round(z * 9) * 5.3), c = Math.abs(x) + Math.abs(y) + Math.abs(z) > 1.1 ? 0.88 : 1; P.setXYZ(k, x * e * c, y * e * c, z * e * c); } geo.computeVertexNormals();
    const st = this.surface('rock_face_03'), o = new THREE.InstancedMesh(geo, mat3('#d8ccc6', { roughness: 0.9, metalness: 0, map: st.map, normalMap: st.normalMap }), this.RUBBLE.length * 2); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; group.add(o);
    const M0 = new THREE.Matrix4().makeScale(0, 0, 0), list = []; this.RUBBLE.forEach(([x, z, s], k) => { for (const j of [0, 1]) list.push({ x: x + j * s * 1.2, z: z + j * s * 0.7, s: (j ? 0.6 : 1.25) * s, ph: 2 + k % 2, wait: hash(k * 3.7 + j) * 1.1 + j * 0.12, r: [hash(k + j) * 6, hash(k * 2 + j) * 6, hash(k * 5 + j) * 6], t: null, h: 0, down: false }); });
    for (let k = 0; k < list.length; k++) o.setMatrixAt(k, M0); C.rubble = { o, list, G, m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(), at: new THREE.Object3D() }; group.add(C.rubble.at); for (const r of C.ruin) group.add(r.at);
    // the cracks: branching out from under his throne; R: how far along the way, so they can grow
    const t = this.crackMap(), U = C.cracks = { uMap: { value: t }, uK: { value: 0 }, uT: { value: 0 }, uC: { value: new THREE.Color('#8a2cff') } };
    const f = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.S - 8, ARENA.S - 8), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D uMap; uniform float uK, uT; uniform vec3 uC; varying vec2 vU; void main() { vec4 q = texture2D(uMap, vU); float far = (1.0 - q.r) / 0.784, on = smoothstep(far - 0.02, far + 0.05, uK * 1.12) * step(0.05, q.r), deep = smoothstep(0.4, 0.95, q.g), edge = smoothstep(0.08, 0.2, q.g);
        float beat = 0.8 + 0.2 * sin(uT * 3.2 - far * 9.0); vec3 c = mix(vec3(0.05, 0.03, 0.05), mix(uC, vec3(1.0, 0.86, 1.0), smoothstep(0.85, 1.0, q.g) * 0.6) * beat, deep); gl_FragColor = vec4(c, on * max(edge * 0.8, deep)); }` }));
    f.rotation.x = -Math.PI / 2; f.position.y = 0.7; f.renderOrder = 1; f.visible = false; this.root.add(f); C.crackMesh = f;
  },
  crackMap() { // (drawn once and kept)
    if (this.crackTex) return this.crackTex;
    const N = 1024, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), rnd = this.seeded(431); g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.lineCap = 'round'; g.globalCompositeOperation = 'lighten';
    const crack = (x, y, a, w, d, L) => { // straight, angular breaks: they zigzag about their way, and split at the corners
      let way = a; for (let k = 0; k < L; k++) {
        const l = 24 + rnd() * 40, b = way + (k % 2 ? 1 : -1) * (0.25 + rnd() * 0.6), nx = x + Math.cos(b) * l, ny = y + Math.sin(b) * l, v = Math.round(255 - 200 * Math.min(1, d));
        for (const [q, e] of [[2.1, 70], [0.62, 255]]) { g.strokeStyle = `rgb(${v},${e},0)`; g.fillStyle = g.strokeStyle; g.lineWidth = Math.max(1.6, w * q * (0.75 + rnd() * 0.5)); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); }
        x = nx; y = ny; d += l / N * 0.95; way += (rnd() - 0.5) * 0.3; w *= 0.93; if (w > 4 && rnd() < 0.3) crack(x, y, way + (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.5), w * 0.6, d, L * 0.45); if (x < -20 || x > N + 20 || y > N + 20 || y < -20) break;
      } };
    g.lineCap = 'butt'; g.lineJoin = 'miter'; for (const [x, a] of [[360, 2.45], [455, 1.8], [590, 1.35], [675, 0.7]]) crack(x, 16, a, 15, 0, 24);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; this.sharedMaps.add(t); return (this.crackTex = t);
  },
  updateRuin(m, C, R, ph, fallen) {
    const dt = 1 / 60, dust = (at, n, size, rise, spread) => { if (!R) return; for (let k = 0; k < n; k++) { const w = at.position.clone(); at.position.x += (Math.random() - 0.5) * spread; at.position.z += (Math.random() - 0.5) * spread * 0.5; at.updateMatrixWorld(true); this.rustPuff(R, at, k % 3 ? '#b8a48c' : '#8a7664', size, rise); at.position.copy(w); } }; // (real time: it all comes down while he's raging in slow motion)
    C.ruin.forEach((r, i) => {
      if (!r.on && ph >= 2 + i) { r.on = true; r.wait = 0.35; r.v = 0; Sound.ko(); }
      if (!r.on || r.rest) return; if ((r.wait -= dt) > 0) { r.top.position.x = r.x + (Math.random() - 0.5) * 9; if (Math.random() < 0.4) { r.at.position.set(r.x, r.y, -1300); dust(r.at, 1, 60, 30, 260); } return; }
      r.v += (0.5 + 3.4 * Math.sin(r.a)) * dt; r.a += r.v * dt; const end = 1.44; if (r.a > end) { r.a = end; r.hits++; r.v *= -0.24; r.at.position.set(r.x + r.side * 430, r.y - 60, -1240); dust(r.at, r.hits > 1 ? 4 : 12, 150, 60, 700); Sound.wall(r.hits > 1 ? 300 : 900); if (r.hits > 2 || Math.abs(r.v) < 0.05) r.rest = true; }
      r.top.rotation.z = -r.side * r.a; r.top.position.set(r.x, r.y - 46 * (r.a / end), r.top.position.z);
    });
    const Q = C.rubble; let moved = false;
    Q.list.forEach((q, k) => {
      if (q.down || q.ph > ph) return; if (q.t == null) q.t = -q.wait; q.t += dt; if (q.t < 0) return; moved = true; const y0 = 980, g = 1500, fall = Math.sqrt(2 * y0 / g), rest = Q.G + q.s * 0.3; let y, spin;
      if (q.t < fall) { y = rest + y0 - 0.5 * g * q.t * q.t; spin = 1 + (fall - q.t) * 2.6; } else { const u = q.t - fall; if (!q.hit) { q.hit = true; Q.at.position.set(q.x, Q.G + 20, q.z); dust(Q.at, q.s > 50 ? 3 : 1, q.s * 0.9, 34, q.s); if (q.s > 60) Sound.wall(420); } y = rest + Math.max(0, 90 * u - 0.5 * 900 * u * u); spin = 1; if (u > 0.3) { y = rest; q.down = true; } }
      Q.e.set(0.16 * Math.sin(q.r[0]) + (spin - 1) * 1.7, q.r[1], 0.16 * Math.sin(q.r[2]) + (spin - 1) * 1.1); Q.q.setFromEuler(Q.e); Q.m.compose(Q.p.set(q.x, y, q.z), Q.q, Q.s.set(q.s, q.s, q.s)); Q.o.setMatrixAt(k, Q.m);
    });
    if (moved) Q.o.instanceMatrix.needsUpdate = true;
    const U = C.cracks, want = fallen ? 0 : [0, 0.5, 1][Math.min(2, ph - 1)]; U.uK.value += clamp(want - U.uK.value, -dt * 0.5, dt * 0.55); U.uT.value = C.clock; C.crackMesh.visible = U.uK.value > 0.01;
  },
  updateScrapcastle(m, C) {
    const { t: mt, h } = this.homeHeat(m, C, 1.8), B = m.boss, P = this.bossParts, R = P && P.jk, real = 1 / 60; if (!C.jib) return;
    // its own clock: the yard's at work through his entrance and after he's gone too, and slows with the slow motion
    const t = C.clock = (C.clock || 0) + real * (m.slowT > 0 ? EPIC.slow : 1), dt = real * (m.slowT > 0 ? EPIC.slow : 1), ph = B ? B.phase : 1, fallen = !!B && B.hp <= 0, roar = R && R.roar > 0 ? 1 : 0;
    if (!C.lit) { C.lit = true; for (const pl of m.pillars) this.castleFire(C, this.root, pl.x - ARENA.CX, 128, pl.y - ARENA.CY, 48, pl.x * 0.011 + pl.y * 0.007, 3); const E = P && P.epic; this.epicAtmosphere(E ? E.level : 0); }
    if (C.rubble) this.updateRuin(m, C, R, ph, fallen);
    C.wild += ((fallen ? 0.35 : Math.min(1.5, (ph - 1) * 0.45 + 0.7 * roar + 0.3 * h)) - C.wild) * Math.min(1, dt * 2.4); const W = C.wild;
    // fire: taller as the storm builds; it leaps when he roars
    for (const f of C.fires) { const fl = 1 + 0.12 * Math.sin(t * 11 + f.k * 9) * Math.sin(t * 7.3 + f.k * 5); for (const c of f.cards) { c.U.uT.value = t + f.k; c.U.uK.value = 0.78 + 0.3 * W; c.U.uR.value = c.r * (0.95 + 0.22 * W) * (0.97 + 0.05 * fl); } f.h.scale.setScalar(f.r * f.glow * fl * (1 + 0.15 * W)); f.h.material.opacity = 0.42 + 0.12 * W; }
    // the furnace: its fire is his. It lives while he does
    const want = fallen ? 0.12 : R ? clamp(0.15 + R.heat * 0.95, 0.1, 1.5) : 0.5; C.door.material.uniforms.uT.value = t; const u = C.door.material.uniforms.uHeat; u.value += (want - u.value) * Math.min(1, dt * 2.5); C.doorGlow.material.opacity = clamp(0.5 * u.value, 0, 0.6); C.spin = (C.spin || 0) + dt * (0.06 + 0.32 * u.value); C.cog.rotation.y = C.spin;
    // the crane: from the heap to the yard and back, its load swinging after it
    const a = -0.42 + 0.5 * Math.sin(t * (0.34 + 0.1 * Math.min(1, W))), o = C.jibA == null ? a : C.jibA; C.jibA = a; const v = dt > 0 ? (a - o) / dt : 0; C.jib.rotation.y = a; C.sv = ((C.sv || 0) + (-(C.sw || 0) * 5.5 - (v - (C.jv || 0)) * 26) * dt) * Math.max(0, 1 - 0.5 * dt); C.jv = v; C.sw = clamp((C.sw || 0) + C.sv * dt, -0.24, 0.24);
    C.claw.position.set(-900 + 300 * Math.sin(a), C.G0 == null ? (C.G0 = C.jib.position.y - 10) : C.G0, -540 + 300 * Math.cos(a)); C.claw.rotation.set(0, a, C.sw, 'YXZ');
    // the crusher: down (slowly, then the crunch), and up; the car underneath springs back into shape, every time
    const T = 5.4, c = (t * (1 + 0.3 * W)) % T, dn = c < 1.5 ? 0 : c < 2.5 ? Math.pow((c - 1.5) / 1, 2.4) : c < 3.1 ? 1 : c < 4.1 ? 1 - (c - 3.1) : 0, low = 42 + 26, y = 195 - (195 - low) * dn; C.ram.position.y = y;
    const free = c >= 3.1 && c < T ? c - 3.1 : 9, tall = 104, room = (y - 42) / tall, boing = free < 2.2 ? 1 + Math.exp(-free * 2.6) * -Math.cos(free * 13) * 0.75 : 1, k = clamp(Math.min(room, free < 9 ? Math.max(0.22, boing) : 1), 0.2, 1.4), wd = 1 + (1 - Math.min(1, k)) * 0.16; C.victim.scale.set(C.vy * wd, C.vy * k, C.vy * wd);
    if (c >= 2.5 && c < 2.6 && C.hitAt !== Math.floor(t / 2)) { C.hitAt = Math.floor(t / 2); C.crash = 1; } C.crash = Math.max(0, C.crash - dt * 3); C.press.position.y = -60 + 2.4 * C.crash * Math.sin(t * 70);
    // the traffic lights: green, amber, red with the phases; blinking when he roars, all green once he's down
    const on = fallen ? 'G' : ph >= 3 ? 'R' : ph === 2 ? 'Y' : 'G', blink = (roar || fallen) && Math.sin(t * 14) < 0; for (const q of ['R', 'Y', 'G']) { const s = C.sig[q]; if (!s) continue; const lit = on === q && !blink; s.userData.c = s.userData.c || s.color.clone(); s.color.copy(s.userData.c).multiplyScalar(lit ? 1 : 0.22); s.emissiveIntensity = lit ? 1.5 : 0.02; }
    // the banners: restless with the wind; the winner's colour once he has fallen
    C.cloth.uT.value = t; C.cloth.uWind.value += (0.32 + 0.42 * W - C.cloth.uWind.value) * Math.min(1, dt * 1.5); if (fallen && m.winner && B.dieT > 1.6) { C.cloth.uCol.value.set(m.winner.char.color); C.win = Math.min(1, C.win + dt * 0.8); } C.cloth.uWin.value = C.win;
  },
});

// It joins the homes' lists, though nobody but the King lives there (boss: homeOf takes it without a stage's `home`).
{
  const H = Render3D.HOMES.king = { model: 'castle', boss: true, make: 'Scrapcastle', pillar: 'KcPillar', tile: 420, surfaces: ['rock_face_03', 'rusty_metal_02', 'metal_plate_02', 'rusty_corrugated_iron'], base: ['@ashlar', '#8e8280', 0.9, 0], wall: ['@ashlar', '#c2b6b2', 0.85, 0], core: ['KcStone', 'KcStoneDark'] };
  Render3D.MODELS[H.model] = H.model; const W = Render3D.WORLDS.king; W[0] = [...new Set([...W[0], H.model])]; W[1] = [...new Set([...W[1], ...H.surfaces])]; Render3D.CORE_LOOK.king = H.core;
  const paint = (tint, rough = 0.6) => ['metal_plate_02', tint, rough, 0.05, 170, 1.3];
  Object.assign(Render3D.JUNGLE_SURFACES, {
    KcStone: ['@ashlar', '#c2b6b2', 0.88, 0, 420], KcStoneDark: ['@ashlar', '#8e8280', 0.9, 0, 420], KcIron: ['metal_plate_02', '#8a8296', 0.5, 0.25, 130, 1.1], KcDark: ['metal_plate_02', '#46414f', 0.6, 0.15, 130], KcRust: ['rusty_metal_02', '#d88a5c', 0.8, 0.05, 150, 1.15], KcTin: ['rusty_corrugated_iron', '#e8c0a0', 0.8, 0, 120, 1.4],
    KcPlum: paint('#7e4cc4'), KcTeal: paint('#34a39c'), KcRed: paint('#c43c34'), KcYellow: paint('#e6a62c'), KcCream: paint('#d8ccb0'), KcGold: ['metal_plate_02', '#ffc850', 0.32, 0.7, 120, 1.25], KcChrome: ['metal_plate_02', '#dfe4f0', 0.26, 0.75, 120, 1.35], KcRubber: ['metal_plate_02', '#2c2933', 0.9, 0, 90], KcGlass: ['@soft', '#5a6c88', 0.15, 0.2, 200], KcWood: ['wood_planks', '#c08a5c', 0.85, 0, 90],
  });
}
