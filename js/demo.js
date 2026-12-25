/* demo.js: the map on the Little Robot page. The planning and driving are in planner.js. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const canvas = $("plan"), g = canvas.getContext("2d");
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue("--" + name).trim();
  const COLORS = { ink: color("ink"), accent: color("accent"), card: color("card"), muted: color("muted") };
  const ORANGE = color("guess"), GREEN = color("solo"), GRID = color("grid");
  const { CELL, RADIUS } = Planner;
  const STEP = 1000 / 60, SEARCH_MS = 700;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const robot = new Planner.Robot(0.6);
  let width = 0, height = 0, blocks = [], walls = [], grid = null;
  let target = null, order = [], shown = 0, planned = [];   // the last search and its route
  let refused = false;                                      // was it last sent somewhere it can't go?
  let searchStart = 0, seed = 7, frame = 0, last = 0, owed = 0;

  // ---------- a random layout of blocks ----------
  function random() {                                       // small seeded generator
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function layout() {
    blocks = [];
    // the edges of the map count as obstacles too
    walls = [[-99, -99, width + 99, 0], [-99, height, width + 99, height + 99], [-99, -99, 0, height + 99], [width, -99, width + 99, height + 99]];
    const wanted = Math.max(3, Math.round(width * height / 42000)), big = Math.min(1, width / 700);
    for (let tries = 0; blocks.length < wanted && tries < 400; tries++) {
      const w = (50 + 150 * random()) * (0.5 + 0.5 * big), h = (40 + 130 * random()) * (0.5 + 0.5 * big);
      const x = random() * (width - w), y = random() * (height - h);
      // leave room to drive between blocks, and keep the starting corner clear
      const gap = 2 * Planner.CLEAR + CELL;
      if (x < 90 && y + h > height - 90) continue;
      if (blocks.some((b) => x < b[2] + gap && x + w > b[0] - gap && y < b[3] + gap && y + h > b[1] - gap)) continue;
      blocks.push([x, y, x + w, y + h]);
    }
    grid = Planner.makeGrid(boxes(), 0, 0, width, height);
    robot.grid = grid;
    order = []; planned = []; shown = 0; target = null;
    robot.halt();
    robot.trail = []; refused = false;
    Object.assign(robot, { x: 40, y: height - 40, t: 0 });
  }
  const boxes = () => blocks.concat(walls);

  // ---------- plan and drive ----------
  // plans a route to the target and returns the squares searched. Without a way there,
  // the robot is left standing where it is.
  function plan() {
    const start = Planner.nearest(grid, robot.x, robot.y, (i) => !grid.blocked[i]);
    const goal = Planner.nearest(grid, target.x, target.y, (i) => !grid.blocked[i]);
    const found = Planner.search(grid, start);
    if (found.from[goal] < 0) robot.halt();
    else robot.follow(Planner.route(grid, found.from, goal));
    return found.order;
  }
  function send(x, y) {
    const say = (text) => { $("plan-text").textContent = text; };
    target = { x: Math.min(width - 1, Math.max(0, x)), y: Math.min(height - 1, Math.max(0, y)) };
    robot.halt();
    robot.retries = 0;
    robot.trail = [];
    order = []; planned = []; shown = 0;
    refused = Planner.isBlocked(grid, target.x, target.y);
    if (refused) {
      say("Too close to a block, so the robot stays where it is.");
      draw();
      return;
    }
    order = plan();
    refused = !robot.path;
    planned = refused ? [] : robot.path.slice();
    const searched = `Searched ${order.length.toLocaleString("en")} squares and found `;
    say(searched + (refused ? "no way there, so the robot stays where it is." : `a route ${planned.length} squares long.`));
    if (reducedMotion.matches) {                            // no animation: show the result
      shown = order.length;
      for (let n = 0; n < 5000 && robot.step(boxes(), target); n++) if (robot.stale) plan();
      draw();
      return;
    }
    searchStart = performance.now();
    wake();
  }
  function tick(now) {
    frame = 0;
    owed = Math.min(owed + now - last, 70);
    last = now;
    // first the search spreads out, then the robot sets off
    const part = Math.min(1, (now - searchStart) / SEARCH_MS);
    shown = Math.round(order.length * part);
    let moving = true;
    for (; owed >= STEP; owed -= STEP) {
      if (part < 1) continue;
      if (robot.stale) plan();
      moving = robot.step(boxes(), target);
    }
    draw();
    if (moving) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (!frame) { last = performance.now(); owed = 0; frame = requestAnimationFrame(tick); }
  }

  // ---------- draw ----------
  function draw() {
    g.clearRect(0, 0, width, height);
    const square = (i, inset = 0.5) => g.fillRect((i % grid.cols) * CELL + inset, Math.floor(i / grid.cols) * CELL + inset, CELL - 2 * inset, CELL - 2 * inset);
    for (let i = 0; i < grid.blocked.length; i++) {
      g.fillStyle = grid.blocked[i] ? ORANGE : GRID;
      g.globalAlpha = grid.blocked[i] ? 0.2 : 0.55;
      square(i);
    }
    // searched squares: the ones found first are brightest
    g.fillStyle = COLORS.accent;
    for (let n = 0; n < shown; n++) { g.globalAlpha = 0.42 - 0.32 * n / order.length; square(order[n]); }
    g.globalAlpha = 1;
    blocks.forEach(([x0, y0, x1, y1]) => {
      g.fillStyle = "#3a4454"; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeStyle = COLORS.muted; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    });
    if (planned.length && shown === order.length) {
      g.fillStyle = GREEN;
      planned.forEach(([x, y]) => g.fillRect(x - 2.5, y - 2.5, 5, 5));
      if (robot.path && robot.path.length) {                // where it is steering right now
        g.strokeStyle = GREEN; g.lineWidth = 2;
        g.beginPath(); g.moveTo(robot.x, robot.y); g.lineTo(...robot.path[0]); g.stroke();
      }
    }
    if (target) {                                           // a pin where it was sent
      const { x, y } = target;
      g.fillStyle = refused ? ORANGE : COLORS.accent; g.strokeStyle = COLORS.ink; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 7, y - 14); g.arc(x, y - 18, 8, Math.PI * 0.83, Math.PI * 0.17); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = COLORS.ink; g.beginPath(); g.arc(x, y - 18, 2.6, 0, 2 * Math.PI); g.fill();
    }
    robot.draw(g, COLORS);
  }

  // ---------- controls ----------
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
    if (w === width && h === height) return;
    width = w; height = h;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    layout();
    draw();
  }
  canvas.addEventListener("click", (e) => {
    const box = canvas.getBoundingClientRect();
    send(e.clientX - box.left, e.clientY - box.top);
  });
  canvas.addEventListener("keydown", (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!move || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const from = target || robot;
    send(from.x + 40 * move[0], from.y + 40 * move[1]);
  });
  $("new-layout").addEventListener("click", () => {
    layout();
    $("plan-text").textContent = "New layout. Send the robot somewhere.";
    draw();
  });
  new ResizeObserver(size).observe(canvas);
  size();
})();
