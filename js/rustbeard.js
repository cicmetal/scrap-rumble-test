// Captain Rustbeard, the Furnace Beard (tools/blender/rustbeard2.py), brought to life. On top of Render3D, after arenas.js.
// A fire burns in his belly and all through his beard, and it shows how he is: every bolt he swallows feeds it (heat),
// it roars when he scores or goes FULL SAIL, chokes when he's hit, and goes out for good when he sinks.
// furnaceCaptain runs every frame after captainShip (render3d.js), which rolls and sinks the ship itself; captainCam is
// his entrance and the push in on him when he rages and when he goes down; holdSpot sets the bolts he holds on his rail.
Object.assign(Render3D, {
  // Which mood he's in, for his face, brows, beard, anchor and parrot. t: his clock (R.t).
  captainMood(m, B, R) {
    const p = B.p;
    if (B.hp <= 0 || !p.alive) return 'out';
    if (!R.lit) return 'asleep';
    if (R.roar > 0) return 'roar';
    if (R.robbed > 0) return 'shock';
    if (p.ouch > 0.25) return 'ouch';
    if (R.gulp > 0) return 'gulp';
    if (p.joy > 0) return 'joy';
    if (p.stun > 0) return 'dizzy';
    if (B.broad || B.volley || (B.cannon && B.cannon.aim)) return 'focus';
    if (B.hp <= B.maxHp * 0.2) return 'worry';
    return B.phase > 1 ? 'rage' : 'calm';
  },
  // For each mood: eye [upper lid down, its slant (+: scowling), lower lid up, pupil size], mouth [half width, open, curve (+: a grin)],
  // brows [height, slant], spyglass out, anchor arm up, heat added.
  CAPTAIN_MOODS: {
    calm: { eye: [0.26, 0.3, 0.05, 1], mouth: [44, 0.05, 0.45], brow: [0, 0.16], spy: 0.15, arm: 0, heat: 0 },
    rage: { eye: [0.3, 0.55, 0.12, 0.8], mouth: [54, 0.5, -0.5], brow: [-0.012, 0.36], spy: 0.35, arm: 0.12, heat: 0.1 },
    focus: { eye: [0.4, 0.35, 0.3, 0.7], mouth: [30, 0.04, -0.3], brow: [-0.012, 0.3], spy: 1, arm: 0.75, heat: 0.3 },
    joy: { eye: [0.12, 0.15, 0.58, 1], mouth: [62, 0.9, 0.9], brow: [0.022, 0.1], spy: 0.1, arm: 0.6, heat: 0.4 },
    gulp: { eye: [0.05, 0.05, 0.3, 1.1], mouth: [22, 0.9, 0], brow: [0.024, 0], spy: 0.1, arm: 0, heat: 0.5 },
    ouch: { eye: [0, 0, 0, 0.4], mouth: [40, 0.75, -0.8], brow: [0.032, -0.3], spy: 0, arm: -0.25, heat: -0.4 },
    shock: { eye: [0, 0, 0, 0.3], mouth: [26, 1, -0.2], brow: [0.036, -0.35], spy: 0.9, arm: 0.5, heat: 0.1 },
    worry: { eye: [0.12, -0.35, 0.1, 0.65], mouth: [42, 0.2, -0.7], brow: [0.016, -0.3], spy: 0.1, arm: 0.05, heat: -0.2 },
    dizzy: { eye: [0.25, 0, 0.1, 0], mouth: [40, 0.2, 0], brow: [0.01, -0.12], spy: 0.05, arm: -0.2, heat: -0.25 },
    roar: { eye: [0.08, 0.5, 0, 0.6], mouth: [58, 1.15, -0.1], brow: [0.01, 0.4], spy: 0, arm: 1, heat: 1.1 },
    asleep: { eye: [0.97, 0, 0, 1], mouth: [30, 0, 0], brow: [-0.02, 0], spy: -0.3, arm: -0.3, heat: -1 },
    out: { eye: [0.5, -0.3, 0.2, 0], mouth: [34, 0, -0.6], brow: [0.01, -0.3], spy: -0.3, arm: -0.4, heat: -2 },
  },

  // ---------- setting him up (once per match) ----------
  rustSetup(m, P) {
    const s = P.sled, kit = s.kit, node = s.bot.children[0], get = n => s.bot.getObjectByName(n);
    if (!kit || !get('Part_Beard')) return null;
    const list = (n, c) => Array.from({ length: c }, (_, k) => get(n + k)).filter(Boolean);
    const at = o => o && { o, x: o.position.x, y: o.position.y, z: o.position.z };
    const R = { node, head: s.bot.userData.head, brows: list('Part_Brow_', 2).map(at), stache: list('Part_Stache_', 2), beard: at(get('Part_Beard')), hat: at(get('Part_Hat')),
      spy: [at(get('Part_Spy_1')), at(get('Part_Spy_2'))], strands: list('Part_Strand_', 9).map(o => ({ o, x: 0, xv: 0, z: 0, zv: 0 })), arm: get('Part_AnchorArm'), wheel: get('Part_Wheel'),
      parrot: at(get('Part_Parrot')), wings: list('Part_Wing_', 2), stack: get('Fx_rbstack'), tips: list('Fx_rbtip_', 2), glow: get('Fx_rbbeard'),
      guns: Array.from({ length: 4 }, (_, k) => kit.sled.getObjectByName('Fx_rbgun_' + k)).filter(Boolean),
      t: null, heat: 0.05, roar: 0, robbed: 0, gulp: 0, held: 0, lit: false, phase: 1, chest: false, ouch: 0, kick: 0, die: 0, hop: 0, hopV: 0, pose: null, armV: 0, arm1: 0, lag: 0, u: null, look: 0, lookTo: 0, next: 0,
      flap: 0, wheelA: 0, drop: 0, full: 0, burn: 0, v: new THREE.Vector3(), w: new THREE.Vector3() };
    this.rustMaterials(R, s, kit);
    this.rustFire(R, s);
    this.rustRig(R, m, kit);
    return R;
  },
  // His own materials: the painted face, coals in the beard, fire behind the belly's door, cloth that hangs and smoulders.
  rustMaterials(R, s, kit) {
    const node = R.node, U = R.U = { uT: { value: 0 }, uHeat: { value: 0 }, uSway: { value: 0 }, uWind: { value: 1 } };
    node.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert(), toP = o => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    node.traverse(o => { if (o.isMesh && o.material.name === 'Hat') { o.material.color.set('#4b3a33'); o.material.roughness = 0.75; } });
    R.lamps = []; R.muzzle = []; const cloth = [];
    const fire = (o, frag) => { o.material = new THREE.ShaderMaterial({ uniforms: { ...U, uM: { value: toP(o) } },
      vertexShader: 'uniform mat4 uM; varying vec3 vO, vN; void main() { vO = (uM * vec4(position, 1.0)).xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uT, uHeat; varying vec3 vO, vN;\n' + this.SUN_NOISE + frag }); o.castShadow = false; };
    node.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (n === 'RbFace') this.rustFaceScreen(R, o);
      else if (n === 'RbEmber') fire(o, `void main() { // lumps of coal, black outside, burning in the cracks between them
        vec3 q = vO * 19.0; float n = fbm(q + vec3(0.0, -uT * 0.12, uT * 0.05)), k = fbm(q * 0.55 + vec3(3.0, -uT * 0.5, 0.0)), crack = 1.0 - abs(2.0 * fbm(q * 1.25 + 7.0) - 1.0);
        float h = clamp(uHeat, 0.0, 1.6), g = clamp(pow(crack, 3.5) * (0.5 + 1.1 * h) + (k - 0.62 + 0.26 * h) * 1.5 * h, 0.0, 1.3);
        g *= smoothstep(0.02, 0.3, h) * (0.88 + 0.12 * sin(uT * 7.0 + n * 9.0));
        float lit = 0.5 + 0.5 * clamp(dot(normalize(vN), normalize(vec3(0.3, 0.8, 0.5))), 0.0, 1.0);
        vec3 c = vec3(0.115, 0.075, 0.062) * lit * (0.6 + 0.9 * n);
        c = mix(c, vec3(0.74, 0.12, 0.015), smoothstep(0.05, 0.34, g)); c = mix(c, vec3(1.0, 0.42, 0.05), smoothstep(0.28, 0.64, g)); c = mix(c, vec3(1.0, 0.82, 0.34), smoothstep(0.62, 1.1, g));
        gl_FragColor = vec4(c, 1.0); }`);
      else if (n === 'RbFire') fire(o, `void main() { // flames behind the door
        vec2 q = vec2(vO.x, vO.y - 0.12) * 9.0; float n = fbm(vec3(q.x * 1.4, q.y * 0.9 - uT * 1.7, uT * 0.4)), g = clamp(uHeat * 0.75 + 0.5 - q.y * 0.55 + (n - 0.5) * 1.5, 0.0, 1.3) * smoothstep(0.02, 0.25, uHeat);
        vec3 c = mix(vec3(0.07, 0.03, 0.025), vec3(0.8, 0.14, 0.015), smoothstep(0.08, 0.4, g)); c = mix(c, vec3(1.0, 0.46, 0.06), smoothstep(0.35, 0.72, g)); c = mix(c, vec3(1.0, 0.85, 0.42), smoothstep(0.74, 1.15, g)); gl_FragColor = vec4(c, 1.0); }`);
      else if (n === 'RbLens' || n === 'RbTip') { if (!R.lamps.includes(o.material)) R.lamps.push(o.material); }
      else if (/^(Body|CoatIn|Trim|CoatPatch|Thread)$/.test(n)) cloth.push(o);
    });
    const shine = new Set(); for (const q of [node, kit.sled]) q.traverse(o => { if (o.isMesh && /^(Brass|Trim|Copper|SGold|Steel)$/.test(o.material.name)) shine.add(o.material); }); // (his metal catches the sky even with the sun behind him)
    for (const q of shine) { q.metalness = 0.62; q.emissive.copy(q.color); q.emissiveIntensity = 0.16; }
    kit.sled.traverse(o => { if (o.isMesh && o.material.name === 'RbMuzzle' && !R.muzzle.includes(o.material)) R.muzzle.push(o.material); });
    // the coat (with what's sewn on it): it hangs from his shoulders, swings against the ship's way and ripples, freest at the
    // hem, only ever outward from his belly. Its hem is burnt, and smoulders as he heats up.
    const headMat = s.bot.userData.headMat; R.tint = headMat; R.sleeve = null;
    for (const o of cloth) {
      const mine = o.parent === node || (o.parent && o.parent.name === 'Pilot');
      if (!mine) { if (o.material === headMat) { o.material = headMat.clone(); o.material.userData = {}; R.sleeve = o.material; o.material.roughness = 0.88; } continue; }
      const body = o.material === headMat, k = body ? o.material : (o.material = o.material.clone()), M = toP(o); if (!body) k.userData = {};
      if (/^(Body|CoatIn|CoatPatch)$/.test(k.name)) { k.roughness = 0.88; k.side = THREE.DoubleSide; }
      k.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U, { uM: { value: M }, uW: { value: M.clone().invert() } });
        sh.vertexShader = 'uniform float uT, uSway, uWind; uniform mat4 uM, uW; varying vec3 vC;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 q = (uM * vec4(transformed, 1.0)).xyz; vC = q; float v = clamp((0.36 - q.y) / 0.36, 0.0, 1.0); v = v * v * (1.4 - 0.4 * v);
            float ax = abs(q.x), on = max(smoothstep(0.13, 0.2, ax), step(q.z, 0.0)) * smoothstep(0.43, 0.38, ax); vec2 d = normalize(q.xz + vec2(0.0001)); float a = atan(q.x, -q.z);
            float w = 0.5 + 0.35 * sin(uT * 2.3 - v * 3.2 + a * 3.0) + 0.2 * sin(uT * 4.1 - v * 5.0 - a * 7.0), side = uSway * sign(q.x) ;
            float push = v * on * (0.034 * w * uWind + 0.1 * max(0.0, side) + 0.012 * abs(uSway));
            q.xz += d * push; q.x += uSway * 0.035 * v * on; q.y += push * 0.3 * v; transformed = (uW * vec4(q, 1.0)).xyz; }`);
        if (body) sh.fragmentShader = 'uniform float uT, uHeat; varying vec3 vC;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
            float wn = fbm(vC * 16.0), bn = fbm(vC * 34.0 + 5.0), low = 0.105 + 0.075 * wn - vC.y; // worn thin and sooty, burnt along the hem
            diffuseColor.rgb *= 0.62 + 0.62 * wn; float weave = sin(vC.y * 900.0) * sin((vC.x + vC.z) * 900.0); diffuseColor.rgb *= 1.0 + 0.05 * weave;
            float burnt = smoothstep(0.0, 0.055, low - 0.03 * bn); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.017, 0.016), burnt * 0.94);`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += vec3(1.0, 0.27, 0.03) * smoothstep(0.35, 1.3, uHeat) * smoothstep(0.022, 0.0, abs(low - 0.03 * bn - 0.012)) * (0.5 + 0.6 * sin(uT * 3.0 + vC.x * 30.0 + bn * 12.0));`);
      };
      k.customProgramCacheKey = () => body ? 'rbcoat' : 'rbtrim'; k.needsUpdate = true; o.frustumCulled = false;
    }
  },
  // The stove glass he looks out of: a canvas the size of the whole window.
  rustFaceScreen(R, mesh, h = 200) {
    const pos = mesh.geometry.attributes.position, uv = new Float32Array(pos.count * 2), v = new THREE.Vector3(), P = [];
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; mesh.updateMatrix();
    for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrix); P.push(v.x, v.y); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    for (let k = 0; k < pos.count; k++) { uv[k * 2] = (P[k * 2] - x0) / (x1 - x0); uv[k * 2 + 1] = (P[k * 2 + 1] - y0) / (y1 - y0); }
    mesh.geometry = mesh.geometry.clone(); mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); mesh.userData.ownGeo = true;
    const c = document.createElement('canvas'); c.width = 256; c.height = h;
    const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    mesh.material = new THREE.MeshBasicMaterial({ map: tex }); mesh.material.userData.ownMap = true; mesh.castShadow = false;
    R.face = { g: c.getContext('2d'), tex, blink: 3 };
  },
  // Flames, smoke, sparks. The flames are cards that always face the camera, with a fire drawn in the shader.
  rustFire(R, s) {
    const frag = `uniform float uK, uS; varying vec2 vP; uniform float uT; void main() {
      float y = vP.y * 0.5 + 0.5, x = vP.x + 0.16 * sin(uT * 3.1 + uS * 7.0 + y * 3.0) * y, n = fbm(vec3(x * 2.6 + uS * 9.0, y * 2.3 - uT * 1.75, uT * 0.45 + uS * 3.0));
      float b = (1.0 - y * (1.75 - 0.75 * uK)) - abs(x) * (1.25 + 1.5 * y) + (n - 0.5) * (0.7 + 1.3 * y), f = smoothstep(0.02, 0.42, b) * smoothstep(0.0, 0.1, y);
      vec3 c = mix(vec3(0.85, 0.13, 0.01), vec3(1.0, 0.45, 0.05), smoothstep(0.1, 0.45, f * (0.55 + b * 0.7))); c = mix(c, vec3(1.0, 0.86, 0.4), smoothstep(0.42, 0.95, b));
      gl_FragColor = vec4(c, f * min(1.0, uK * 1.6)); }`;
    const card = (host, x, y, z, r, k, seed) => { const U = { uK: { value: 0 }, uS: { value: seed } }, c = this.sunCard('FxRustFlame', frag, U, 3); c.position.set(x, y, z); host.add(c); return { c, U: c.material.uniforms, r, k, y }; };
    const B = R.beard.o; // r: how big, k: how hot he must be before it shows; behind his cheeks and round the beard, never over his face
    R.flames = [card(B, -0.185, 0.02, -0.03, 0.17, 0.42, 0.1), card(B, 0.185, 0.02, -0.03, 0.17, 0.42, 0.7), card(B, -0.13, -0.2, -0.02, 0.13, 0.3, 0.3), card(B, 0.13, -0.2, -0.02, 0.13, 0.36, 0.9), card(B, -0.225, 0.14, -0.08, 0.15, 0.85, 0.5), card(B, 0.225, 0.14, -0.08, 0.15, 0.85, 0.2)];
    if (R.stack) R.flames.push(card(R.stack, 0, 0.0, 0, 0.13, 0.9, 0.6));
    R.tips.forEach((o, k) => R.flames.push(Object.assign(card(o, 0, 0, 0, 0.085, 0.8, 0.35 + k * 0.4), { tip: true })));
    const soft = (color, size, host, x, y, z) => { const h = this.halo(color, size); h.position.set(x, y, z); host.add(h); return h; };
    R.halo = soft('#ff6a1a', 1, R.glow, 0, 0, 0.02);
    R.puffs = Array.from({ length: 40 }, () => { const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeMap(), color: '#6a625c', transparent: true, depthWrite: false, opacity: 0 })); q.visible = false; this.root.add(q); return { s: q, life: 0, max: 1, v: new THREE.Vector3(), size: 1, a: 1 }; });
    R.puffT = 0;
    const N = 48, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-9999), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    R.pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: this.dotMap(), size: 6, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.02 })); R.pts.frustumCulled = false; this.root.add(R.pts);
    R.sparks = Array.from({ length: N }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3() })); R.sparkDue = 0;
  },
  // Sails, flag and the treasure chest, hung on the ship in the game's units (x along her, y up, z out into the arena).
  rustRig(R, m, kit) {
    const rig = R.rig = new THREE.Group(); rig.scale.setScalar(0.01); kit.sled.add(rig);
    const big = this.sailMap(true), plain = this.sailMap(false), flagTex = this.flagMap(), U = R.S = { uT: R.U.uT, uWind: { value: 0.6 }, uSway: R.U.uSway, uBurn: { value: 0 }, uHot: { value: 0 } };
    const cloth = (tex, w0, w1, h, x, y, z, flag) => { // w0 / w1: wide at the top / bottom; y: its top edge, on the yard
      const u = { uDrop: { value: 1 }, uSize: { value: new THREE.Vector3(w0, w1, h) }, uSeed: { value: x * 0.013 + y * 0.007 } };
      const mt = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.16 });
      mt.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U, u);
        sh.vertexShader = `uniform float uT, uWind, uSway, uDrop, uSeed; uniform vec3 uSize; varying vec2 vQ;
          vec3 sail(vec2 q) { float a = q.x, v = 1.0 - q.y; ${flag ? `
            float amp = a * (0.35 + 0.65 * a), ph = a * 7.0 - uT * (4.0 + 2.0 * uWind);
            return vec3(-a * uSize.x * (0.97 - 0.05 * sin(ph)), -v * uSize.z - 5.0 * a * a + 2.4 * amp * sin(ph * 0.7 + v), 6.5 * amp * sin(ph + v * 1.2) + uSway * 14.0 * a * a);` : `
            float roll = mix(0.07, 1.0, uDrop), y = v * roll, belly = sin(3.1416 * a) * pow(sin(3.1416 * clamp(v * 0.94, 0.0, 1.0)), 0.7) * uDrop, fold = (1.0 - uDrop) * 2.6;
            float gust = uWind * (1.0 + 0.16 * sin(uT * 1.3 + uSeed * 9.0) + 0.08 * sin(uT * 3.7 + uSeed * 5.0));
            float z = uSize.z * 0.3 * belly * gust + 1.1 * uDrop * v * sin(uT * 5.0 + a * 9.0 - v * 6.0 + uSeed) * (0.35 + abs(a - 0.5)) + fold * sin(v * 40.0) + fold;
            float x = (a - 0.5) * mix(uSize.x, uSize.y, v) * (1.0 - 0.06 * belly);
            return vec3(x + uSway * 5.0 * v * v * sin(3.1416 * a), -y * uSize.z * (1.0 - 0.03 * belly * gust) + 3.0 * v * uDrop * (1.0 - pow(abs(a * 2.0 - 1.0), 2.0)), z);`} }
          ` + sh.vertexShader.replace('#include <beginnormal_vertex>', `vQ = uv; vec3 sP = sail(uv); vec3 objectNormal = normalize(cross(sail(uv + vec2(0.01, 0.0)) - sP, sail(uv + vec2(0.0, 0.01)) - sP)${flag ? ' * -1.0' : ''});`).replace('#include <begin_vertex>', 'vec3 transformed = sP;');
        sh.fragmentShader = 'uniform float uT, uBurn, uHot; varying vec2 vQ;\n' + this.SUN_NOISE + '\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', `
            float bn = fbm(vec3(vQ * vec2(5.0, 5.0), 2.0)), eat = uBurn * 1.5 - vQ.y * 0.9 - bn * 0.6; if (eat > 0.0) discard;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.02), smoothstep(-0.2, -0.03, eat) * step(0.001, uBurn));
            #include <alphatest_fragment>`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += vec3(1.0, 0.36, 0.05) * smoothstep(-0.07, 0.0, eat) * step(0.001, uBurn) * 1.6 + diffuseColor.rgb * vec3(1.0, 0.45, 0.16) * uHot * (1.0 - vQ.y) * 0.8;`);
      };
      mt.customProgramCacheKey = () => flag ? 'rbflag' : 'rbsail';
      const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 16, 12), mt); o.position.set(x, y, z); o.frustumCulled = false; rig.add(o);
      return { o, u, mt };
    };
    // (the yards: x -124 and 124, lower ones at 198, upper ones at 250 and 238; the lower sails' booms at 110)
    R.sails = [cloth(big, 72, 68, 86, -124, 196, -2), cloth(big, 72, 68, 86, 124, 196, -2)];
    R.tops = [cloth(plain, 56, 66, 47, -124, 249, -2), cloth(plain, 56, 66, 36, 124, 237, -2)];
    R.flag = cloth(flagTex, 46, 46, 28, -124, 292, -9, true); R.flag.o.castShadow = false;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 34, 6), mat3('#25262b', { metalness: 0.6, roughness: 0.4 })); pole.position.set(-124, 278, -9); rig.add(pole);
    if (m.boss.def.chest && m.boss.solo && !m.teams) { // the treasure chest, up on the stern castle's roof till it's knocked off
      R.box = this.makeChest(); const g = R.box.g; if (g.parent) g.parent.remove(g); rig.add(g); g.scale.setScalar(0.46); g.position.set(-133, 71, 24); g.rotation.y = 0.12; g.visible = true; R.box.halo.visible = false;
    }
    R.flash = R.guns.map(o => { const h = this.halo('#ffb040', 1); h.visible = false; this.root.add(h); return { h, o, t: 9 }; });
  },
  // Painted once and kept: heavy red canvas sewn from strips, sooty at the foot, mended, a few holes burnt in it; the big ones
  // carry his mark, a skull in flames.
  sailMap(mark) {
    const key = mark ? 'sailBig' : 'sailPlain'; if (this[key]) return this[key];
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), rnd = this.seeded(mark ? 41 : 87);
    g.fillStyle = '#a02a26'; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '40,8,10' : '230,110,80'},${0.05 + rnd() * 0.08})`; g.fillRect(k * S / 6, 0, S / 6, S); }
    for (let k = 0; k < 900; k++) { const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 34, q = g.createRadialGradient(x, y, 0, x, y, r), a = 0.03 + rnd() * 0.05; q.addColorStop(0, `rgba(${rnd() < 0.55 ? '30,8,8' : '240,150,110'},${a})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.globalAlpha = 0.1; for (let k = 0; k < S; k += 3) { g.fillStyle = k % 2 ? '#000' : '#fff'; g.fillRect(0, k, S, 1); g.fillRect(k, 0, 1, S); } g.globalAlpha = 1;
    for (let k = 1; k < 6; k++) { const x = k * S / 6; g.strokeStyle = 'rgba(35,6,8,.55)'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke(); g.strokeStyle = 'rgba(240,200,150,.45)'; g.lineWidth = 2; g.setLineDash([7, 8]); g.beginPath(); g.moveTo(x + 5, 0); g.lineTo(x + 5, S); g.stroke(); g.setLineDash([]); }
    if (mark) {
      g.save(); g.translate(S / 2, S * 0.53); g.scale(1.22, 1.22);
      g.fillStyle = '#e8842c'; g.beginPath(); g.moveTo(-88, 40); // the flames
      for (const [cx, cy, x, y] of [[-118, -20, -84, -70], [-82, -36, -62, -30], [-66, -92, -30, -132], [-36, -84, -14, -78], [-6, -116, 14, -152], [14, -98, 34, -76], [52, -88, 60, -112], [72, -62, 64, -34], [88, -44, 98, -58], [112, -2, 86, 42]]) g.quadraticCurveTo(cx, cy, x, y);
      g.quadraticCurveTo(60, 112, 0, 112); g.quadraticCurveTo(-62, 112, -88, 40); g.fill();
      g.strokeStyle = g.fillStyle = '#efe0ba'; g.lineCap = 'round'; g.lineWidth = 19; // crossed bones
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-104 * s, 18); g.lineTo(104 * s, 100); g.stroke(); for (const [x, y] of [[-104 * s, 18], [104 * s, 100]]) for (const d of [-1, 1]) { g.beginPath(); g.arc(x + Math.sign(x) * 4, y + d * 10, 13, 0, 7); g.fill(); } }
      g.lineWidth = 9; g.strokeStyle = '#5e1512'; g.beginPath(); g.ellipse(0, 2, 66, 60, 0, 0, 7); g.stroke(); g.beginPath(); g.ellipse(0, 2, 66, 60, 0, 0, 7); g.fill(); this.roundedRect(g, -34, 40, 68, 44, 16); g.fill(); // the skull
      g.fillStyle = '#3a0d0c'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 27, 8, 17, 20, s * 0.15, 0, 7); g.fill(); } g.beginPath(); g.moveTo(0, 28); g.lineTo(-8, 44); g.lineTo(8, 44); g.fill();
      g.restore();
    }
    const patch = (x, y, w, h, a, col) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-w / 2 + 3, -h / 2 + 4, w, h); g.fillStyle = col; g.fillRect(-w / 2, -h / 2, w, h); g.strokeStyle = '#ecd9ac'; g.lineWidth = 3; g.setLineDash([9, 7]); g.strokeRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10); g.restore(); };
    if (mark) { patch(84, 96, 78, 66, 0.12, '#8a6a42'); patch(436, 404, 88, 60, -0.16, '#5c1c22'); } else { patch(150, 300, 92, 80, 0.1, '#8a6a42'); patch(390, 170, 70, 84, -0.12, '#5c1c22'); }
    const soot = g.createLinearGradient(0, S * 0.6, 0, S); soot.addColorStop(0, 'rgba(15,8,8,0)'); soot.addColorStop(1, 'rgba(15,8,8,.72)'); g.fillStyle = soot; g.fillRect(0, S * 0.6, S, S * 0.4);
    // the edge rope, then burnt holes and a ragged foot (cut out)
    g.strokeStyle = '#c9ad74'; g.lineWidth = 9; g.beginPath(); g.moveTo(4, S); g.lineTo(4, 4); g.lineTo(S - 4, 4); g.lineTo(S - 4, S); g.stroke();
    const hole = (x, y, r) => { const pts = Array.from({ length: 13 }, (_, k) => { const a = k / 13 * 6.283, q = r * (0.7 + rnd() * 0.5); return [x + Math.cos(a) * q, y + Math.sin(a) * q]; }), path = k => { g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo : g.moveTo).call(g, x + (a - x) * k, y + (b - y) * k)); g.closePath(); g.fill(); }; g.fillStyle = 'rgba(12,6,6,.85)'; path(1.45); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; path(1); g.globalCompositeOperation = 'source-over'; };
    for (const [x, y, r] of mark ? [[430, 88, 15], [66, 330, 12], [120, 440, 18]] : [[90, 110, 14], [300, 400, 20], [440, 350, 11]]) hole(x, y, r);
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, S); for (let x = 0; x <= S; x += 16) g.lineTo(x, S - 4 - rnd() * 13 - (rnd() < 0.13 ? 22 : 0)); g.lineTo(S, S); g.fill(); g.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; this.sharedMaps.add(t); return (this[key] = t);
  },
  flagMap() {
    if (this.rustFlag) return this.rustFlag; const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d');
    g.fillStyle = '#1c1719'; g.fillRect(0, 0, 256, 160); g.translate(120, 78); g.strokeStyle = g.fillStyle = '#efe0ba'; g.lineWidth = 11; g.lineCap = 'round';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-62 * s, 2); g.lineTo(62 * s, 52); g.stroke(); for (const [x, y] of [[-62 * s, 2], [62 * s, 52]]) for (const d of [-1, 1]) { g.beginPath(); g.arc(x, y + d * 7, 8, 0, 7); g.fill(); } }
    g.beginPath(); g.ellipse(0, -10, 38, 36, 0, 0, 7); g.fill(); this.roundedRect(g, -19, 12, 38, 26, 8); g.fill(); g.fillStyle = '#1c1719'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 15, -6, 10, 12, 0, 0, 7); g.fill(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(256, 0); for (const [x, y] of [[238, 18], [250, 36], [226, 58], [246, 84], [232, 108], [252, 132], [236, 160]]) g.lineTo(x, y); g.lineTo(256, 160); g.fill();
    const t = new THREE.CanvasTexture(c); this.sharedMaps.add(t); return (this.rustFlag = t);
  },
  roundedRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); },

  // ---------- every frame ----------
  furnaceCaptain(m, B, P) {
    if (P.rb === undefined && this.models['bot:rustbeard']) P.rb = this.rustSetup(m, P);
    const R = P.rb; if (!R) return;
    const s = P.sled, p = B.p, show = B.def.show;
    // his own clock: it also runs through his entrance and after he's beaten, and slows with the slow motion
    const t = m.time + Math.min(m.cineT || 0, show.rise) + B.introT + (m.winner ? m.victoryT : 0), dt = R.t == null ? 0 : clamp(t - R.t, 0, 0.05), ease = k => 1 - Math.exp(-dt * k); R.t = t;
    const out = B.hp <= 0 || !p.alive, rnd = (a, b) => a + Math.random() * (b - a);
    // what just happened
    if (!R.lit && !out && (B.introT > 1.35 || (!m.cine && m.countdown <= 0))) { R.lit = true; R.roar = 1.5; R.hopV = 1.5; if (B.introT > 0) for (let k = 0; k < 7; k++) this.rustPuff(R, R.stack, '#3a332f', 26, 95); }
    if (B.phase > R.phase) { R.phase = B.phase; R.roar = 1.7; R.hopV = 1.6; }
    if (B.chest && !R.chest) { R.chest = true; R.robbed = 1.3; if (R.box) R.box.g.visible = false; }
    if (B.hold.length > R.held && !out) { R.gulp = 0.55; R.heat += 0.35; } R.held = B.hold.length;
    if (p.ouch > R.ouch + 0.2) { R.hopV = 1.3; R.jolt = 1; for (let k = 0; k < 6; k++) this.rustPuff(R, k % 3 ? R.stack : R.glow, '#4a423d', 20, 70); } R.ouch = p.ouch || 0;
    if (B.kick > R.kick + 0.2) { const k = Math.floor(Math.random() * R.guns.length); for (const j of [k, (k + 2) % R.guns.length]) if (R.flash[j]) { R.flash[j].t = 0; for (let n = 0; n < 3; n++) this.rustPuff(R, R.guns[j], '#d8d0c6', 13, 12, 34); } } R.kick = B.kick;
    for (const k of ['roar', 'gulp', 'robbed']) R[k] = Math.max(0, R[k] - dt); R.jolt = Math.max(0, (R.jolt || 0) - dt * 1.6);
    if (out && !R.die) R.dieT = t; if (out) R.die = t - R.dieT + 1e-4;
    const mood = this.captainMood(m, B, R), M = this.CAPTAIN_MOODS[mood], still = out ? 0 : 1;
    // the fire: how hot he burns
    const base = R.phase > 1 ? 0.88 : 0.5, want = out || !R.lit ? 0 : Math.max(0.12, base + 0.13 * B.hold.length + M.heat + 0.05 * Math.sin(t * 2.2));
    R.heat += (want - R.heat) * ease(out ? 1.6 : want > R.heat ? 7 : 2.6); const H = R.heat, U = R.U; U.uT.value = t; U.uHeat.value = H;
    // how he slides along the wall, and what swings behind it
    let v = 0; if (dt > 0) { const x = s.g.position.x, z = s.g.position.z, yaw = s.g.rotation.y; if (R.px != null) v = ((x - R.px) * Math.cos(yaw) - (z - R.pz) * Math.sin(yaw)) / dt / 260; R.px = x; R.pz = z; }
    R.lag += (clamp(v, -1.3, 1.3) - R.lag) * ease(5); U.uSway.value = -R.lag + 0.12 * Math.sin(t * 0.9);
    // ---- posture
    if (!R.pose) R.pose = JSON.parse(JSON.stringify(M)); const Q = R.pose, e = ease(mood === 'ouch' || mood === 'roar' ? 22 : 12);
    for (const k of ['eye', 'mouth', 'brow']) Q[k].forEach((_, i) => { Q[k][i] += (M[k][i] - Q[k][i]) * e; }); Q.spy += (M.spy - Q.spy) * ease(8);
    let open = Q.mouth[1]; if (mood === 'joy') open *= 0.45 + 0.55 * Math.abs(Math.sin(t * 15)); if (mood === 'roar') open *= 0.92 + 0.08 * Math.sin(t * 40); if (mood === 'gulp') open *= Math.max(0, Math.sin(R.gulp / 0.55 * Math.PI));
    const hd = R.head; // (its turn is set by placeSled, its nods by captainFace's moods)
    const shake = mood === 'ouch' ? Math.sin(t * 50) * 0.1 * R.jolt : mood === 'roar' ? Math.sin(t * 44) * 0.025 : 0, laugh = mood === 'joy' ? Math.abs(Math.sin(t * 15)) : 0;
    const nod = { calm: 0.03 * Math.sin(t * 1.4), rage: 0.05 + 0.03 * Math.sin(t * 2.6), focus: 0.13, joy: -0.12 - 0.1 * laugh, gulp: -0.2 * Math.sin(R.gulp / 0.55 * Math.PI), ouch: -0.22 * R.jolt, shock: -0.12, worry: 0.08, dizzy: 0.05 + 0.05 * Math.sin(t * 2.5), roar: -0.24 + 0.04 * Math.sin(t * 9), asleep: 0.3, out: 0.34 }[mood];
    const tip = { dizzy: 0.17 * Math.sin(t * 4.6), joy: 0.06 * Math.sin(t * 7.5), worry: 0.04 * Math.sin(t * 9), shock: 0.05 }[mood] || 0;
    R.nod = (R.nod || 0) + (nod - (R.nod || 0)) * ease(mood === 'joy' ? 26 : 13); R.tip = (R.tip || 0) + (tip - (R.tip || 0)) * ease(13);
    const yaw = clamp(hd.rotation.y, -0.62, 0.62); hd.rotation.set(R.nod, yaw * (R.lit || out ? 1 : 0), R.tip + shake);
    const settle = Math.max(0, Math.sin(t * 1.7)) * 0.006 * still, heave = mood === 'joy' ? 0.02 * laugh : mood === 'roar' ? 0.035 : settle; // (his boiler breathes)
    R.node.scale.set(1 + heave * 0.5, 1 + heave, 1 + heave * 0.5);
    R.brows.forEach((b, k) => { b.o.position.y = b.y + Q.brow[0] + (mood === 'rage' ? 0.003 * Math.sin(t * 23 + k) : 0); b.o.rotation.z = (k ? 1 : -1) * Q.brow[1]; });
    const [s1, s2] = R.spy, reach = Math.max(-0.3, Q.spy); if (s1) s1.o.position.z = s1.z + 0.026 * reach; if (s2) s2.o.position.z = s2.z + 0.034 * reach + (mood === 'focus' ? 0.004 * Math.sin(t * 13) : 0);
    R.stache.forEach((o, k) => { const d = k ? 1 : -1; o.rotation.z = d * (0.16 * Q.mouth[2] * 0.6 + (mood === 'roar' || mood === 'joy' ? 0.1 + 0.05 * Math.sin(t * 24 + k) : 0) + 0.02 * Math.sin(t * 2.1 + k)); });
    R.beard.o.position.y = R.beard.y - 0.036 * Math.max(0, open - 0.12); R.beard.o.rotation.x = -0.06 * Math.max(0, open) - Math.max(0, R.nod) * 0.75 - Math.max(0, -R.nod) * -0.3; R.beard.o.rotation.z = -0.35 * R.tip - 0.05 * R.lag;
    // the hat jumps when he's hit or roars; beaten, it's blown off, and comes down where he was (see the end)
    R.hopV -= 9 * dt; R.hop += R.hopV * dt; if (R.hop < 0) { R.hop = 0; R.hopV = R.hopV < -0.5 ? -R.hopV * 0.3 : 0; }
    if (R.hat && !R.lostHat) { R.hat.o.position.y = R.hat.y + R.hop * 0.75; R.hat.o.rotation.x = -R.hop * 0.9; R.hat.o.rotation.z = R.hop * 0.7; }
    // chains and pipes: each a little pendulum, pushed by the ship's way and his head
    const turn = hd.rotation.y; if (R.turn == null) R.turn = turn; const spin = dt > 0 ? clamp((turn - R.turn) / dt, -4, 4) : 0; R.turn = turn;
    R.strands.forEach((q, k) => { for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r); q.zv = (q.zv + (-q.z * 85 - R.lag * 14 - spin * 3 + (laugh ? 14 * Math.cos(t * 15 + k) : 0)) * h) * Math.max(0, 1 - 3.6 * h); q.z += q.zv * h; q.xv = (q.xv + (-q.x * 90 - (R.roar > 0 ? 22 + 14 * Math.sin(t * 21 + k * 2) : 0) - R.jolt * 20) * h) * Math.max(0, 1 - 4 * h); q.x += q.xv * h; }
      q.z = clamp(q.z, -0.2, 0.2); q.x = clamp(q.x, -0.42, 0.02); q.o.rotation.z = q.z + 0.03 * still * Math.sin(t * 1.9 + k * 1.3) - R.tip * 0.5; q.o.rotation.x = q.x - 0.02 - 0.02 * still * Math.sin(t * 1.5 + k); });
    // the anchor: up to give the order, down with it as the guns go
    let up = M.arm + 0.04 * Math.sin(t * 1.6) * still; if (mood === 'focus') up = B.kick > 0.3 ? -0.2 : 0.85 + 0.05 * Math.sin(t * 6); if (mood === 'joy') up = 0.35 + 0.55 * laugh; if (mood === 'dizzy') up = -0.2 + 0.1 * Math.sin(t * 5);
    for (let r = dt; r > 1e-5; r -= 0.012) { const h = Math.min(0.012, r); R.armV = (R.armV + (up - R.arm1) * 130 * h) * Math.max(0, 1 - 13 * h); R.arm1 += R.armV * h; }
    if (R.arm) R.arm.rotation.set(-0.85 * R.arm1, 0.08 * R.arm1, -0.28 * Math.max(0, R.arm1));
    if (R.wheel) { R.wheelA += clamp(-R.lag * 1.5 - R.wheelA, -4 * dt, 4 * dt); R.wheel.rotation.z = R.wheelA + (mood === 'dizzy' ? 0.5 * Math.sin(t * 6) : 0) + (out ? R.die * 5 : 0); }
    this.rustParrot(R, t, dt, mood, out, ease);
    // ---- lights and fire
    const flick = 1 + 0.18 * Math.sin(t * 21) * Math.sin(t * 13.7); for (const q of R.lamps) q.emissiveIntensity = Math.max(0.02, (q.name === 'RbLens' ? 0.5 + 1.2 * H + (mood === 'focus' ? 1.6 + Math.sin(t * 18) : 0) : 0.15 + 1.5 * H) * flick * (H > 0.06 ? 1 : 0.1));
    const aim = B.broad || B.volley; for (const q of R.muzzle) q.emissiveIntensity = out ? 0 : aim ? 1.6 + Math.sin(t * 22) : 0.02;
    R.tint.color.set(p.char.body); // (stunned, a bot's paint goes icy; his is a cloth coat)
    if (p.stun > 0 && !(p.hitFlash > 0)) for (const q of s.kit.glowMats) q.emissiveIntensity = 0; // (nor does the wood of his ship)
    if (R.sleeve) R.sleeve.color.copy(R.tint.color);
    for (const f of R.flames) { const k = clamp((H - f.k) / 0.55, 0, 1.15); f.c.visible = k > 0.03; if (!f.c.visible) continue; f.U.uT.value = t; f.U.uK.value = k; const r = f.r * (0.55 + 0.6 * k + (R.roar > 0 ? 0.35 : 0)); f.U.uR.value = r; f.c.position.y = (f.y || 0) + r * (f.y ? 0.8 : 0.62); }
    R.halo.visible = H > 0.1; R.halo.scale.setScalar(0.5 + 0.45 * H * flick); R.halo.material.opacity = clamp(0.32 * H, 0, 0.5);
    for (const f of R.flash) { f.t += dt; f.h.visible = f.t < 0.12; if (f.h.visible) { this.root.worldToLocal(f.o.getWorldPosition(f.h.position)); f.h.scale.setScalar(95 * (1 - f.t * 4)); } }
    // smoke from his stovepipe: thin while he's calm, thick and dark as he heats up; black and heavy once he's out
    if (P.guns3 && !out) B.guns.forEach((g, k) => { const o = P.guns3[k]; if (g.out > 0 && t > (o.smokeT || 0)) { o.smokeT = t + 0.11; this.rustPuff(R, o.barrel, Math.random() < 0.3 ? '#8a847d' : '#f1ede6', 46, 80); } }); // (a knocked-out cannon smokes)
    if (t > R.puffT && R.stack && s.g.visible && (R.lit || out)) { R.puffT = t + (out ? 0.07 : H > 0.8 ? 0.12 : 0.26); this.rustPuff(R, out && Math.random() < 0.6 ? R.glow : R.stack, out ? (R.die < 0.8 ? '#cfc9c2' : '#1f1b19') : H > 0.8 ? '#3f3732' : '#857c74', out ? 24 : 11 + 8 * H, 42 + 30 * H); }
    for (const q of R.puffs) { if (q.life <= 0) { q.s.visible = false; continue; } q.life -= dt; const k = 1 - Math.max(0, q.life) / q.max; q.v.multiplyScalar(Math.max(0, 1 - 0.9 * dt)); q.s.position.addScaledVector(q.v, dt); q.s.position.x += 5 * dt * Math.sin(t + q.a * 9); q.s.scale.setScalar(q.size * (1 + 2 * k)); q.s.material.opacity = q.a * Math.min(1, k * 7) * Math.pow(1 - k, 0.8); }
    this.rustSparks(R, t, dt, H, out);
    // ---- the rig: under way with her lower sails; FULL SAIL drops the topsails, and she strains at them; beaten, they burn
    R.full += ((R.phase > 1 && !out ? 1 : 0) - R.full) * ease(2.6); R.drop += ((R.lit || out || m.cine > 0 ? 1 : 0) - R.drop) * ease(2); if (out) R.burn = Math.min(1.1, R.burn + dt * 0.48);
    R.S.uWind.value = (0.62 + 0.4 * R.full + 0.12 * Math.abs(R.lag)) * (out ? 0.4 : 1); R.S.uBurn.value = R.burn; R.S.uHot.value = clamp(H - 0.4, 0, 1) * 0.55;
    for (const q of R.sails) q.u.uDrop.value = R.drop; for (const q of R.tops) q.u.uDrop.value = R.phase > 1 || out ? Math.max(0.02, R.full, out ? 0.5 : 0) : 0.02;
    for (const q of [...R.sails, ...R.tops, R.flag]) q.o.visible = R.burn < 1.05;
    // ---- his entrance: she comes up the bay bow first, only her lamps lit, and swings round broadside into her berth
    if (m.cine > 0 && !out) {
      const E = this.captainEntry(this.entryTime(m)), turnIn = R.wasYaw != null && dt > 0 ? (E.yaw - R.wasYaw) / dt : 0; R.wasYaw = E.yaw;
      s.g.position.x += E.x; s.g.position.z += E.z; s.g.position.y += E.y + 7 * Math.sin(t * 1.9) * E.sea; s.g.rotation.y += E.yaw;
      R.heel = (R.heel || 0) + (clamp(turnIn, -1.6, 1.6) * 0.05 - (R.heel || 0)) * ease(5); if (s.kit.sled) s.kit.sled.rotation.x += R.heel; s.bot.rotation.x += R.heel; if (s.kit.sled) s.kit.sled.rotation.z += E.lift; s.bot.rotation.z += E.lift; // (leaning out of the turn)
      hd.rotation.y = clamp(-E.yaw * 0.42, -0.6, 0.6); // (he looks where she's going)
      if (!R.prow) { R.prow = [150, 128].map((x, k) => { const o = new THREE.Object3D(); o.position.set(x, 28, k ? 36 : -32); R.rig.add(o); return o; }); R.sprayT = 0; }
      if (E.sea > 0.3 && t > R.sprayT) { R.sprayT = t + 0.06; for (const o of R.prow) this.rustPuff(R, o, '#f4fbff', E.sea < 0.95 ? 34 : 24, E.sea < 0.95 ? 66 : 30); }
    }
    // (sinking by a corner, she drifts clear of its barrel first)
    if (out) { if (!R.base) R.base = { x: s.g.position.x, z: s.g.position.z }; const n = SIDES[p.i], k = Math.min(1, R.die / 0.9), off = (clamp(p.u, CFG.corner + 215, ARENA.S - CFG.corner - 215) - p.u) * k * k * (3 - 2 * k); s.g.position.x = R.base.x + n.tx * off; s.g.position.z = R.base.z + n.ty * off; // (from where she was hit: placeSled stops setting it before she's gone)
      if (P.chest) { P.chest.g.position.y -= 90 * R.die * R.die; if (R.die > 1) P.chest.g.visible = false; } } // (his chest goes too: the winner needs the room)
    if (out && R.hat) this.rustHat(R, s, m, dt);
    if (R.face && (this.frameNo % 2 || mood !== R.drawn)) { R.drawn = mood; this.rustFace(R, mood, Q, open, t, clamp(turn / 0.6, -1, 1), H); }
  },
  rustPuff(R, at, color, size, rise, fwd = 0) {
    const q = at && R.puffs.find(o => o.life <= 0); if (!q) return;
    this.root.worldToLocal(at.getWorldPosition(q.s.position)); const n = size * 0.25; q.s.position.x += (Math.random() - 0.5) * n; q.s.position.z += (Math.random() - 0.5) * n;
    q.v.set((Math.random() - 0.5) * 16, rise * (0.8 + Math.random() * 0.4), (Math.random() - 0.5) * 12 + fwd); q.life = q.max = 0.9 + Math.random() * 0.7; q.size = size; q.a = 0.5 + Math.random() * 0.25; q.s.material.color.set(color); q.s.material.rotation = Math.random() * 6.28; q.s.visible = true;
  },
  rustSparks(R, t, dt, H, out) { // embers climbing out of his beard, a shower of them when he roars
    R.sparkDue = Math.min(10, R.sparkDue + dt * (out ? (R.die < 0.5 ? 60 : 0) : R.roar > 0.6 ? 70 : H * 13));
    const pos = R.pts.geometry.attributes.position, col = R.pts.geometry.attributes.color;
    R.sparks.forEach((q, k) => {
      if (q.life <= 0 && R.sparkDue >= 1 && R.glow) { R.sparkDue--; this.root.worldToLocal(R.glow.getWorldPosition(q.p)); q.p.x += (Math.random() - 0.5) * 66; q.p.y += Math.random() * 22; const b = R.roar > 0.6 || out ? 2.2 : 1; q.v.set((Math.random() - 0.5) * 60 * b, 45 + Math.random() * 60 * b, 8 + Math.random() * 40 * b); q.life = q.max = 0.7 + Math.random() * 0.9; }
      if (q.life > 0) { q.life -= dt; q.v.x += Math.sin(t * 5 + k) * 60 * dt; q.v.multiplyScalar(Math.max(0, 1 - 1.1 * dt)); q.p.addScaledVector(q.v, dt); }
      const a = q.life > 0 ? q.life / q.max : 0; pos.setXYZ(k, q.p.x, a > 0 ? q.p.y : -9999, q.p.z); if (R.violet) col.setXYZ(k, 0.6 + 0.4 * a, 0.2 + 0.6 * a * a, 1); else col.setXYZ(k, 1, 0.25 + 0.6 * a, 0.05 + 0.3 * a * a);
    });
    pos.needsUpdate = col.needsUpdate = true;
  },
  rustParrot(R, t, dt, mood, out, ease) { // Polly: looks about, hops when he laughs, ducks when he's hit; when the ship goes down she's off
    const q = R.parrot; if (!q) return; const o = q.o;
    if (t > R.next) { R.next = t + 0.8 + Math.random() * 2.2; R.lookTo = (Math.random() * 2 - 1) * 0.75; if (Math.random() < 0.2) R.ruffle = t + 0.5; }
    const wild = mood === 'joy' || mood === 'roar' || mood === 'ouch' || mood === 'shock' || out;
    R.look += ((mood === 'dizzy' ? 0.7 * Math.sin(t * 9) : out ? 0 : R.lookTo) - R.look) * ease(9); R.flap += ((wild ? 0.8 + 0.6 * Math.sin(t * 27) : R.ruffle > t ? 0.3 + 0.25 * Math.sin(t * 30) : 0) - R.flap) * ease(30);
    R.wings.forEach((w, k) => { w.rotation.z = (k ? 1 : -1) * R.flap; }); o.rotation.y = R.look; o.rotation.x = mood === 'asleep' ? 0.4 : mood === 'joy' ? 0.16 * Math.sin(t * 18) : 0.05 * Math.sin(t * 2.7);
    const hop = mood === 'joy' ? 0.02 * Math.abs(Math.sin(t * 13)) : mood === 'roar' || mood === 'shock' ? 0.05 + 0.01 * Math.sin(t * 27) : 0, f = out ? Math.max(0, R.die - 0.25) : 0;
    o.position.set(q.x + f * 0.55, q.y + hop + f * 0.85 + f * f * 0.5, q.z - f * f * 0.5); o.visible = f < 3;
  },
  rustHat(R, s, m, dt) {
    const o = R.hat.o;
    if (!R.lostHat) { if (R.die < 0.45) return;
      o.updateWorldMatrix(true, false); const g = new THREE.Group(); o.matrixWorld.decompose(g.position, g.quaternion, g.scale); this.root.worldToLocal(g.position); this.root.add(g); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.parent.remove(o); g.add(o);
      const n = SIDES[m.boss.p.i]; R.lostHat = { g, v: new THREE.Vector3(n.nx * 42, 330, n.ny * 42), w: 0, r: 0, down: false, e: new THREE.Euler().setFromQuaternion(g.quaternion, 'YXZ') }; }
    const L = R.lostHat, g = L.g;
    if (!L.down) { L.v.y -= 390 * dt; g.position.addScaledVector(L.v, dt); L.r = Math.min(1, L.r + dt * 0.62); g.rotation.set(L.e.x * (1 - L.r) + L.r * Math.PI * 2, L.e.y + L.r * 0.7, L.e.z * (1 - L.r), 'YXZ'); if (g.position.y < 9 && L.v.y < 0) { L.down = true; L.at = R.t; g.position.y = 9; m.burst(g.position.x + ARENA.CX, g.position.z + ARENA.CY, '#9aa3b8', 10, 120); } }
    else { const a = R.t - L.at; g.position.y = 9 + 14 * Math.abs(Math.sin(a * 9)) * Math.exp(-a * 5); g.rotation.x = 0.1 * Math.sin(a * 11) * Math.exp(-a * 3); g.rotation.z = 0.12 * Math.sin(a * 8) * Math.exp(-a * 2.4); } // (rocking to rest)
  },

  // His face, in fire on the dark glass. The spyglass covers the right half: one eye there is, on the left, and the mouth
  // along the bottom, under his moustache.
  rustFace(R, mood, Q, open, t, look, H) {
    const F = R.face, g = F.g, lit = clamp(H * 1.7, 0, 1), hot = clamp(H, 0, 1.4);
    g.globalAlpha = 1; g.shadowBlur = 0;
    const bg = g.createRadialGradient(118, 150, 10, 118, 120, 170); bg.addColorStop(0, `rgb(${22 + 46 * hot},${9 + 11 * hot},5)`); bg.addColorStop(1, '#080403'); g.fillStyle = bg; g.fillRect(0, 0, 256, 200);
    if (lit < 0.04) { F.tex.needsUpdate = true; return; }
    g.globalAlpha = lit;
    const fire = (x, y, r) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, '#fff3c0'); q.addColorStop(0.38, '#ffc24a'); q.addColorStop(0.75, '#ff7a1c'); q.addColorStop(1, '#e8400c'); return q; };
    // ---- the eye
    const ex = 66, ey = 66, r = 37, E = Q.eye, blink = t > F.blink && t < F.blink + 0.14 ? 1 : 0; if (t > F.blink + 0.14) F.blink = t + 2 + Math.random() * 3.5;
    const wide = mood === 'ouch' || mood === 'shock' ? 1.08 : 1, jx = mood === 'ouch' ? Math.sin(t * 60) * 2 : 0, canBlink = !/ouch|shock|roar|dizzy|asleep|out|joy/.test(mood);
    g.save(); g.shadowColor = '#ff5a10'; g.shadowBlur = 16 + 8 * hot;
    if (mood === 'dizzy') { // a coil going round
      g.strokeStyle = '#ffb03a'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k * 0.36 + t * 7, q = 3 + k * 0.78; g[k ? 'lineTo' : 'moveTo'](ex + Math.cos(a) * q, ey + Math.sin(a) * q); } g.stroke();
    } else if (mood === 'out') { g.strokeStyle = '#ff8a2a'; g.lineWidth = 9; g.lineCap = 'round'; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(ex - 19, ey - 19 * d); g.lineTo(ex + 19, ey + 19 * d); g.stroke(); } }
    else {
      const top = canBlink && blink ? 0.96 : E[0], up = -r * wide + 2 * r * wide * top, lo = r * wide - 2 * r * wide * E[2], tilt = E[1] * r; // (the lids: straight edges, the upper one slanting down to his nose when he scowls)
      if (mood === 'rage' || mood === 'roar') { // flames licking up off it
        g.fillStyle = '#ff5a14'; for (let k = 0; k < 4; k++) { const x = ex - 26 + k * 17, h = 17 + 11 * Math.sin(t * 11 + k * 2.1); g.beginPath(); g.moveTo(x - 9, ey - 12); g.quadraticCurveTo(x - 5, ey - 28 - h * 0.4, x + 5 * Math.sin(t * 8 + k), ey - 30 - h); g.quadraticCurveTo(x + 8, ey - 28 - h * 0.3, x + 9, ey - 12); g.fill(); }
      }
      g.beginPath(); g.moveTo(ex - 60, ey + up - tilt); g.lineTo(ex + 60, ey + up + tilt); g.lineTo(ex + 60, ey + 70);
      if (E[2] > 0.02) { g.lineTo(ex + 60, ey + lo + 16); g.quadraticCurveTo(ex, ey + lo - 24 * E[2], ex - 60, ey + lo + 16); } else g.lineTo(ex - 60, ey + 70);
      g.closePath(); g.save(); g.clip(); g.fillStyle = fire(ex + jx, ey, r * 1.05); g.beginPath(); g.ellipse(ex + jx, ey, r * wide, r * wide * 1.02, 0, 0, 7); g.fill(); g.shadowBlur = 0;
      if (mood !== 'asleep') { const px = ex + jx + look * 12, py = ey + (mood === 'worry' ? 5 : 2), pr = 13 * E[3]; g.fillStyle = '#4a0f04'; g.beginPath(); g.ellipse(px, py, pr, pr * 1.2, 0, 0, 7); g.fill(); g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(px - pr * 0.35, py - pr * 0.5, Math.max(1.5, pr * 0.3), 0, 7); g.fill(); }
      g.restore();
    }
    g.restore();
    // ---- the mouth: an opening onto the fire (never anything that reads as teeth)
    const mx = 128, my = 170, w = Q.mouth[0], c = Q.mouth[2], h = 25 * open, wob = mood === 'dizzy' || mood === 'worry' ? 5 : mood === 'ouch' ? 3 : 0, N = 14;
    const y = (q, low) => my - c * 11 * (q * q * 2 - 0.9) - (low ? -1 : 0.75) * h * Math.sqrt(Math.max(0, 1 - q * q)) * (low ? 1 : 0.55) + wob * Math.sin(q * 9 + t * 11);
    g.shadowColor = '#ff5a10'; g.shadowBlur = 14; g.lineJoin = g.lineCap = 'round';
    g.beginPath(); for (let k = 0; k <= N; k++) { const q = k / N * 2 - 1; g[k ? 'lineTo' : 'moveTo'](mx + q * w, y(q, false)); }
    if (open > 0.12) { for (let k = N; k >= 0; k--) { const q = k / N * 2 - 1; g.lineTo(mx + q * w, y(q, true)); } g.closePath(); const f = 1 + 0.12 * Math.sin(t * 17) * Math.sin(t * 7.3), q = g.createRadialGradient(mx, my + 16, 2, mx, my + 8, w * 1.05 * f); q.addColorStop(0, '#fff0b4'); q.addColorStop(0.35, '#ffb53a'); q.addColorStop(0.75, '#ff6a18'); q.addColorStop(1, '#c8300a'); g.fillStyle = q; g.fill(); g.strokeStyle = '#ff6a18'; g.lineWidth = 5; g.stroke();
    } else { g.strokeStyle = '#ff9a34'; g.lineWidth = 8; g.stroke(); }
    g.globalAlpha = 1; g.shadowBlur = 0; F.tex.needsUpdate = true;
  },

  // A bolt he's holding: set on the rail in front of him, glowing in its place, whatever way he's facing.
  HOLD_X: { '-92': -46, 92: 46, '-68': 0, 68: -84, '-44': 84 },
  holdSpot(o, b) {
    const P = this.bossParts, s = P && P.sled; if (!P || !P.rb) return;
    const a = s.g.rotation.y, x = this.HOLD_X[b.grab.off] || 0, z = 60; // (along the ship, and out to her rail)
    o.position.set(s.g.position.x + Math.cos(a) * x + Math.sin(a) * z, s.g.position.y + 54, s.g.position.z - Math.sin(a) * x + Math.cos(a) * z);
  },

  // Where she is t seconds into his entrance, from her berth: off x, y, z, how far she's turned (yaw), and how much she's still at sea.
  // A curve up the channel between the palms and the casks, her bow always pointing along it.
  entryTime(m) { return Math.max(m.cineT || 0, 2.9 * clamp(1.1 - m.cine / 0.6, 0, 1)); }, // (skipped: she hurries in over what's left of it)
  SEA_Y: -66, // (the water's height in the cove: buildCove)
  captainEntry(t) {
    const k = clamp(t / 2.9, 0, 1), u = k * (1.5 - 0.5 * k * k), w = 1 - u, P = [[230, -1500], [-90, -720], [-165, 0], [0, 0]];
    const at = i => w * w * w * P[0][i] + 3 * w * w * u * P[1][i] + 3 * w * u * u * P[2][i] + u * u * u * P[3][i], d = i => 3 * w * w * (P[1][i] - P[0][i]) + 6 * w * u * (P[2][i] - P[1][i]) + 3 * u * u * (P[3][i] - P[2][i]);
    const x = at(0), z = at(1), sea = clamp((-z - 290) / 190, 0, 1), sm = sea * sea * (3 - 2 * sea); // (out on the water; she surges up the beach, bow lifting, and rides on her hover glow, like every sled)
    return { x, z, y: (this.SEA_Y - 25) * sm, lift: 0.15 * Math.sin(Math.PI * sea), yaw: Math.atan2(-d(1), d(0)), sea };
  },

  // The camera on him: his entrance (low over the planks as she sails in, then up to his face as his fire catches), a push
  // in through the slow motion when he goes FULL SAIL, and a lean in to watch him sink. null: the usual view.
  captainCam(m, cp, cl) {
    const B = m.boss, P = this.bossParts, S = B.def.show, V = (x, y, z) => ({ x, y, z }), sm = k => k * k * (3 - 2 * k);
    const mix = (a, b, k) => V(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    const [sx, sy] = B.spot(CFG.paddleInset), n = SIDES[B.p.i], x = sx - ARENA.CX, z = sy - ARENA.CY, out = (d, h, side = 0) => V(x + n.nx * d + n.ny * side, h, z + n.ny * d + n.nx * side);
    if (m.cine > 0) {
      const t = m.cineT, E = this.captainEntry(this.entryTime(m)), ship = V(x + E.x, 118 + E.y, z + E.z), face = out(0, 158); // (it follows the ship in, then settles on his face)
      const keys = [[0, out(500, 62, -215), 0], [2.3, out(440, 100, -190), 0], [3.3, out(325, 178, -46), 1], [4.7, out(350, 186, -20), 1]];
      let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
      const [t0, p0, f0] = keys[i], [t1, p1, f1] = keys[i + 1], k = sm(clamp((t - t0) / (t1 - t0), 0, 1)), settle = sm(1 - clamp(m.cine / 1, 0, 1)), l0 = mix(ship, face, f0), l1 = mix(ship, face, f1);
      return { p: mix(mix(p0, p1, k), cp, settle), l: mix(mix(l0, l1, k), cl, settle) };
    }
    if (!P || this.camFor(m).fp) return null;
    const near = (d, h, side) => B.p.i === 2 ? out(d, h, side) : V(x * 0.6, h, z + d); // (on a side wall: from the player's side, or the view would swing right round)
    if (B.hp > 0 && m.slowT > 0) { const k = Math.sin(Math.PI * clamp(1 - m.slowT / S.phase, 0, 1)) * 0.6; return { p: mix(cp, near(400, 250, 0), k), l: mix(cl, out(0, 150), k) }; }
    if (B.hp <= 0) { P.koCam = (P.koCam || 0) + 1 / 60; const d = P.koCam, k = sm(clamp(d / 0.6, 0, 1)) * (1 - sm(clamp((d - 3) / 1.1, 0, 1))) * 0.55; if (k > 0.001) return { p: mix(cp, near(520, 330, 120), k), l: mix(cl, out(30, 90), k) }; }
    return null;
  },
});
