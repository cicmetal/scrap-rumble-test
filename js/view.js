// Which view a match is drawn in: always '3d' (real 3D models, js/render3d.js). The flat top-down drawing is only
// a fallback for when WebGL or the three.js download is missing (or a phone dropped the WebGL context).

const View = {
  flatScale: 680 / (ARENA.S + 32), // the flat view shrinks the arena (and its rim) to fit between the side panels

  get mode() { return Render3D.ok && !Render3D.lost ? '3d' : 'flat'; },

  // Flat view: draw the match scaled down around the middle of the screen.
  drawFlat(ctx, m) {
    const k = this.flatScale;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(k, k);
    ctx.translate(-ARENA.CX, -ARENA.CY);
    m.draw(ctx);
    ctx.restore();
  },
};
