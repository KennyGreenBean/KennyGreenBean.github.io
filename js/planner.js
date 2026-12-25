/*
  planner.js: how the little robot finds its way. Used by the robot that follows the
  cursor (motion.js) and by the demo on the Little Robot page (demo.js).

  boxes = obstacles, as [left, top, right, bottom]. Everything is in pixels.
*/
(function (root) {
  "use strict";
  const RADIUS = 22;      // nothing on the robot reaches further than this from its centre
  const CLEAR = 25;       // distance the planner keeps from every obstacle
  const CELL = 12;        // size of a grid square
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // is a point within gap of any obstacle?
  const hits = (boxes, x, y, gap) => boxes.some((b) =>
    x > b[0] - gap && x < b[2] + gap && y > b[1] - gap && y < b[3] + gap);

  // 1. split the area into squares, and mark the ones too close to an obstacle.
  // Growing the obstacles by the robot's size means it can be planned for as a single point.
  function makeGrid(boxes, left, top, width, height) {
    const cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
    const blocked = new Uint8Array(cols * rows);
    for (const b of boxes) {
      const c0 = Math.max(0, Math.ceil((b[0] - CLEAR - left) / CELL - 0.5));
      const c1 = Math.min(cols - 1, Math.floor((b[2] + CLEAR - left) / CELL - 0.5));
      const r0 = Math.max(0, Math.ceil((b[1] - CLEAR - top) / CELL - 0.5));
      const r1 = Math.min(rows - 1, Math.floor((b[3] + CLEAR - top) / CELL - 0.5));
      for (let row = r0; row <= r1; row++) blocked.fill(1, row * cols + c0, row * cols + Math.max(c0, c1 + 1));
    }
    return { left, top, cols, rows, blocked,
      x: (i) => left + (i % cols + 0.5) * CELL,
      y: (i) => top + (Math.floor(i / cols) + 0.5) * CELL };
  }

  // the allowed square closest to a point, or -1
  function nearest(grid, x, y, allowed) {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < grid.blocked.length; i++) {
      if (!allowed(i)) continue;
      const d = (grid.x(i) - x) ** 2 + (grid.y(i) - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // 2. breadth-first search: spread out from the start through every free square,
  // remembering which square each one was reached from
  function search({ cols, rows, blocked }, start) {
    const from = new Int32Array(blocked.length).fill(-1), order = [start];
    from[start] = start;
    for (let head = 0; head < order.length; head++) {
      const i = order[head], c = i % cols, row = (i - c) / cols;
      const free = (dc, dr) => c + dc >= 0 && c + dc < cols && row + dr >= 0 && row + dr < rows &&
        !blocked[i + dc + dr * cols];
      const visit = (n) => { if (from[n] < 0) { from[n] = i; order.push(n); } };
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (free(dc, dr)) visit(i + dc + dr * cols);
      // diagonals only when both sides are open, so corners aren't clipped
      for (const [dc, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
        if (free(dc, 0) && free(0, dr) && free(dc, dr)) visit(i + dc + dr * cols);
    }
    return { from, order };
  }

  // 3. walk back from the goal to the start
  function route(grid, from, goal) {
    const path = [];
    for (let i = goal; ; i = from[i]) { path.push([grid.x(i), grid.y(i)]); if (i === from[i]) break; }
    return path.reverse();
  }

  // is a point on a square marked as too close to an obstacle?
  const isBlocked = (grid, x, y) => {
    const c = Math.floor((x - grid.left) / CELL), row = Math.floor((y - grid.top) / CELL);
    return c < 0 || row < 0 || c >= grid.cols || row >= grid.rows || Boolean(grid.blocked[row * grid.cols + c]);
  };

  // can the robot go straight from one point to another?
  function clearLine(solid, x0, y0, x1, y1) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 5);
    for (let k = 1; k <= n; k++)
      if (solid(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, RADIUS + 1)) return false;
    return true;
  }

  // 4. the robot itself: follows a path one step (1/60 s) at a time
  class Robot {
    constructor(pace = 1) {
      Object.assign(this, { x: 0, y: 0, t: 0, speed: 0, pace, path: null, trail: [] });
      this.grid = null;        // set this to also keep its centre off every blocked square
      this.stale = false;      // true when it wants a new path
      this.stuck = this.blind = this.retries = 0;
    }

    follow(path) {
      this.path = path;
      this.stale = false;
      this.stuck = this.blind = 0;
    }

    halt() {
      this.path = null;
      this.speed = 0;
      return false;
    }

    // target = where it was sent, stop = how far short of that to park,
    // ease = 1 normally, falling to 0 to make it stop. Returns false once parked.
    step(boxes, target, stop = 0, ease = 1) {
      const { path } = this;
      if (!path) return false;
      if (ease === 0) return this.halt();
      const solid = (x, y, gap) => hits(boxes, x, y, gap) || (this.grid !== null && isBlocked(this.grid, x, y));
      const end = path[path.length - 1];
      const left = Math.hypot(end[0] - this.x, end[1] - this.y);
      const toTarget = target ? Math.hypot(target.x - this.x, target.y - this.y) : Infinity;
      // distance left to brake in: to the end of the path, or to just short of the target
      const room = Math.min(left, stop && path.length < 12 ? Math.max(0, toTarget - stop) : Infinity);
      if (room < 1.5 && this.speed < 0.4) return this.halt();

      // aim at the furthest point of the path in plain sight
      let aim = 0;
      for (let k = path.length - 1; k > 0; k -= k > 24 ? 4 : 1)
        if (clearLine(solid, this.x, this.y, path[k][0], path[k][1])) { aim = k; break; }
      if (aim > 0) path.splice(0, aim);
      else if (path.length > 1 && Math.hypot(path[0][0] - this.x, path[0][1] - this.y) < 4) path.shift();
      const [ax, ay] = path[0], d = Math.hypot(ax - this.x, ay - this.y);
      // drifted off the line and something is in the way now: plan again from here
      this.blind = aim === 0 && d > 2 * CELL && !clearLine(solid, this.x, this.y, ax, ay) ? this.blind + 1 : 0;
      if (this.blind > 6) { this.stale = true; this.blind = 0; }

      let turn = Math.atan2(ay - this.y, ax - this.x) - this.t;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      // turn on the spot for sharp corners, like a tank drive
      const goal = Math.abs(turn) > 0.35 ? 0
        : clamp(Math.min(room, Math.max(d, path.length > 1 ? 60 : 0)) * 0.06, 0.15, 10) * Math.cos(turn) * this.pace;
      this.speed += (goal - this.speed) * (goal < this.speed ? 0.25 : 0.12);
      this.speed = Math.min(this.speed, 10 * this.pace * ease);
      this.t += clamp(turn * 0.25, -0.16, 0.16) * this.pace * ease;
      const move = Math.min(this.speed, d), { x, y } = this;
      const nx = x + Math.cos(this.t) * move, ny = y + Math.sin(this.t) * move;
      // last line of defence: slide along an obstacle rather than onto it
      if (solid(x, y, RADIUS) || !solid(nx, ny, RADIUS)) { this.x = nx; this.y = ny; }
      else if (!solid(nx, y, RADIUS)) this.x = nx;
      else if (!solid(x, ny, RADIUS)) this.y = ny;

      this.stuck = Math.hypot(this.x - x, this.y - y) < 0.05 && Math.abs(turn) < 0.5 ? this.stuck + 1 : 0;
      if (this.stuck > 30) {
        if (++this.retries > 2) { this.path = null; return false; }
        this.stale = true;
      }
      const tail = this.trail[this.trail.length - 1];
      if (!tail || Math.hypot(tail[0] - this.x, tail[1] - this.y) > 12) {
        this.trail.push([this.x, this.y]);
        if (this.trail.length > 45) this.trail.shift();
      }
      return true;
    }

    // colors = { ink, accent, card, muted }
    draw(g, colors) {
      g.save();
      g.fillStyle = colors.accent;
      this.trail.forEach(([x, y], n) => {
        g.globalAlpha = 0.55 * (n + 1) / this.trail.length;
        g.fillRect(x - 2, y - 2, 4, 4);
      });
      g.globalAlpha = 1;
      g.translate(this.x, this.y); g.rotate(this.t); g.scale(0.8, 0.8);
      g.fillStyle = colors.muted;
      [[-15, -17], [3, -17], [-15, 12], [3, 12]].forEach(([x, y]) => g.fillRect(x, y, 12, 5));
      g.fillStyle = colors.card; g.strokeStyle = colors.ink; g.lineWidth = 2;
      g.fillRect(-17, -12, 34, 24); g.strokeRect(-17, -12, 34, 24);
      g.strokeStyle = colors.accent; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(26, 0); g.stroke();
      g.restore();
    }
  }

  root.Planner = { RADIUS, CLEAR, CELL, hits, isBlocked, makeGrid, nearest, search, route, Robot };
})(globalThis);
