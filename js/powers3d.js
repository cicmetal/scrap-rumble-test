// The bots' powers that stand on the field in 3D, on top of Render3D: Rustbeard's Powder Keg and Nova's Twin Portals.
Object.assign(Render3D, {
  placePowers(m) {
    m.players.forEach((p, i) => {
      const s = this.sleds[i], id = p.ability && p.char.ability; if (!s) return;
      if (id === 'keg') this.placeKeg(m, p, s); else if (id === 'wormhole') this.placePortals(m, p, s);
    });
  },
  // The keg (makeKeg, the boss's too): over in an arc from his boat, tumbling, then upright with its fuse sparking, faster
  // and faster, swelling a little just before it goes.
  placeKeg(m, p, s) {
    const o = s.keg = s.keg || this.makeKeg(), g = p.keg, ab = p.ability, t = m.time; o.g.visible = !!g; if (!g) return;
    const f = Math.min(1, g.t / ab.fly), up = Math.sin(f * Math.PI) * 190 + 30 * (1 - f), hot = clamp((g.t - ab.fly) / ab.fuse, 0, 1), land = g.t - ab.fly;
    o.g.position.set(g.x0 + (g.x - g.x0) * f - ARENA.CX, 19 + up, g.y0 + (g.y - g.y0) * f - ARENA.CY);
    o.g.rotation.set(f < 1 ? f * 12.566 : 0.12 * Math.sin(land * 20) * Math.exp(-land * 6), 0, f < 1 ? f * 6.283 : 0);
    o.g.scale.setScalar(1.12 * (1 + 0.14 * hot * hot * (0.5 + 0.5 * Math.sin(t * 34))));
    const on = Math.sin(t * (10 + hot * 40)) > 0; o.spark.material.color.set(on ? '#ffffff' : '#ff7a1a'); o.spark.scale.setScalar(1 + hot * 0.8 + (on ? 0.3 : 0)); o.halo.material.opacity = 0.5 + hot * 0.5;
  },
  // A portal: a silver ring on four feet, lying just over the floor, with the whirl in it. They open one after the other
  // and close together.
  placePortals(m, p, s) {
    const w = p.wormhole, ab = p.ability; if (!s.portals) s.portals = [this.makePortal(ab), this.makePortal(ab)];
    s.portals.forEach((o, k) => {
      const age = w ? ab.dur - w.t - k * 0.12 : 0, open = w ? clamp(age / 0.3, 0, 1) * clamp(w.t / 0.35, 0, 1) : 0; o.g.visible = open > 0.01; if (!o.g.visible) return;
      const [x, y] = k ? w.b : w.a, e = open * (1.7 - 0.7 * open), soon = w.t < 2 ? 0.75 + 0.25 * Math.sin(m.time * 16) : 1; // (blinking as its time runs out)
      o.g.position.set(x - ARENA.CX, 0, y - ARENA.CY); o.g.scale.set(e, open, e); o.g.rotation.y = k ? 0.6 : 0; o.U.uT.value = m.time * (k ? -1 : 1); o.U.uK.value = soon; o.halo.material.opacity = 0.5 * soon * open;
    });
  },
  makePortal(ab) {
    const g = new THREE.Group(), R = ab.r, silver = mat3('#b8c4d8', { metalness: 0.75, roughness: 0.28, envMap: this.metalEnv(), envMapIntensity: 1 }), gem = mat3(ab.color, { emissive: ab.color, emissiveIntensity: 0.9, roughness: 0.3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 3, 4.2, 12, 48), silver); ring.rotation.x = Math.PI / 2; ring.position.y = 7; ring.castShadow = true; g.add(ring);
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 2 * k + 0.4, x = Math.cos(a) * (R + 3), z = Math.sin(a) * (R + 3), foot = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 6.6, 7, 14), silver), q = new THREE.Mesh(new THREE.SphereGeometry(4, 14, 10), gem);
      foot.position.set(x, 3.5, z); q.position.set(x, 11.5, z); foot.castShadow = true; g.add(foot, q);
    }
    const U = { uT: { value: 0 }, uK: { value: 1 }, uC: { value: new THREE.Color(ab.color) } };
    const pool = new THREE.Mesh(new THREE.CircleGeometry(R + 1, 48), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: this.SUN_NOISE + `uniform float uT, uK; uniform vec3 uC; varying vec2 vP; void main() {
        float r = length(vP), a = atan(vP.y, vP.x) + 3.2 * (1.0 - r) + uT * 2.4, n = fbm(vec3(cos(a) * 2.2, sin(a) * 2.2, r * 4.0 - abs(uT) * 1.1)), arm = 0.5 + 0.5 * sin(a * 3.0 + n * 3.0);
        vec3 c = mix(vec3(0.03, 0.05, 0.16), uC, smoothstep(0.25, 0.95, arm * smoothstep(0.05, 0.75, r) + 0.35 * n)); c = mix(c, vec3(1.0), 0.8 * smoothstep(0.86, 1.0, r) * uK + 0.35 * smoothstep(0.75, 0.95, arm * n * 1.6));
        gl_FragColor = vec4(c, 0.96 * smoothstep(1.0, 0.97, r)); }` }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 6; g.add(pool);
    const halo = this.halo(ab.color, R * 3.6); halo.position.y = 12; g.add(halo); g.visible = false; this.root.add(g);
    return { g, U, halo };
  },
});
