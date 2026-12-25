/*
  motion.js: page animations. Decoration only: without this file, or with
  reduced motion turned on, everything on the page is still visible and works.
*/
(function () {
  "use strict";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches || matchMedia("(forced-colors: active)").matches) return;
  // if the setting changes while the page is open, reload into the still version
  reduced.addEventListener("change", () => location.reload());

  const root = document.documentElement;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const STEP = 1000 / 60;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

  // Where the little robot is on the page and how fast it's going. follower() keeps this
  // up to date and calls robotMoved() so the title's tiles can react.
  const robot = { x: -1e4, y: -1e4, vx: 0, vy: 0 };
  let robotMoved = () => {};

  // ---------- header: page title made of tiles that only the robot can knock around ----------
  function header() {
    const hero = document.querySelector(".hero");
    const title = hero.querySelector("h1");
    const canvas = hero.querySelector("canvas");
    const g = canvas.getContext("2d");
    const css = getComputedStyle(root), color = (name) => css.getPropertyValue("--" + name).trim();
    const INK = color("ink"), BLUE = color("accent"), ACCENTS = [BLUE, color("guess"), color("solo"), INK];
    let width = 0, height = 0, dot = 3, particles = [], heroTop = 0, parked = 0;
    let frame = 0, last = 0, owed = 0, visible = true;

    // sample the real heading, so the particles sit exactly on the text
    function build(scatter) {
      const box = hero.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
      width = box.width; height = box.height;
      heroTop = box.top + scrollY;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);

      const range = document.createRange();
      range.selectNodeContents(title);
      const text = range.getBoundingClientRect(), style = getComputedStyle(title);
      const size = parseFloat(style.fontSize);
      dot = size > 90 ? 3 : 2;
      const w = Math.ceil(text.width), h = Math.ceil(text.height);
      const sample = document.createElement("canvas");
      sample.width = w; sample.height = h;
      const s = sample.getContext("2d", { willReadFrequently: true });
      s.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
      s.fillText(title.textContent, 0, s.measureText("K").fontBoundingBoxAscent);
      const alpha = s.getImageData(0, 0, w, h).data;
      particles = [];
      for (let y = 0; y < h; y += dot) {
        for (let x = 0; x < w; x += dot) {
          if (alpha[4 * (Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)) + 3] < 110) continue;
          const hx = text.left - box.left + x, hy = text.top - box.top + y;
          particles.push({ hx, hy, x: hx, y: hy, vx: 0, vy: 0,
            pull: 0.035 + 0.04 * Math.random(), color: ACCENTS[particles.length % 4] });
        }
      }
      if (!scatter) return;
      // start as a cloud and settle into the title
      for (const p of particles) {
        const a = Math.random() * 2 * Math.PI, r = Math.sqrt(-2 * Math.log(1 - Math.random()));
        p.x += Math.cos(a) * r * size * 0.9;
        p.y += Math.sin(a) * r * size * 0.54;
      }
    }

    // returns true while anything is still moving
    function step() {
      let moving = false;
      const rx = robot.x, ry = robot.y - heroTop;
      const reach = clamp(title.offsetHeight * 0.15, 20, 25);
      const near = rx > -reach && rx < width + reach && ry > -reach && ry < height + reach;
      parked = robot.vx || robot.vy ? 0 : parked + 1;       // steps since the robot stopped
      for (const p of particles) {
        let pushed = false;
        if (near) {
          const dx = p.x - rx, dy = p.y - ry, d = Math.hypot(dx, dy) || 1;
          if (d < reach) {
            // shoved out of the way, and dragged along a little
            const push = (1 - d / reach) * 7;
            p.vx += (dx / d) * push + robot.vx * 0.1;
            p.vy += (dy / d) * push + robot.vy * 0.1;
            pushed = true;
          }
        }
        // tiles held aside by a parked robot come to rest instead of trembling
        if (pushed && parked > 60) { p.vx = p.vy = 0; continue; }
        p.vx = (p.vx + (p.hx - p.x) * p.pull) * 0.82;
        p.vy = (p.vy + (p.hy - p.y) * p.pull) * 0.82;
        p.x += p.vx; p.y += p.vy;
        if (Math.abs(p.vx) + Math.abs(p.vy) > 0.06) moving = true;
        else if (!pushed && Math.abs(p.hx - p.x) + Math.abs(p.hy - p.y) < 2) { p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; }
      }
      return moving;
    }

    function draw() {
      g.clearRect(0, 0, width, height);
      const size = dot - 0.4;
      let current = "";
      for (const p of particles) {
        const c = Math.abs(p.x - p.hx) + Math.abs(p.y - p.hy) > 5 ? p.color : INK;
        if (c !== current) g.fillStyle = current = c;
        g.fillRect(p.x, p.y, size, size);
      }
    }

    function tick(now) {
      frame = 0;
      // fixed 60 Hz steps, so fast screens don't run faster
      let moving = true;
      owed = Math.min(owed + now - last, 70);
      last = now;
      for (; owed >= STEP; owed -= STEP) moving = step();
      draw();
      if (moving && visible) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame && visible) { last = performance.now(); owed = STEP; frame = requestAnimationFrame(tick); }
    }

    robotMoved = () => {
      const y = robot.y - heroTop;
      if (y > -80 && y < height + 80) wake();
    };

    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(hero);

    build(true);
    root.classList.add("particles");
    draw();
    wake();
    let known = width;
    new ResizeObserver(() => {
      const w = hero.clientWidth;
      if (w === known && Math.abs(hero.clientHeight - height) < 1) return;
      known = w;
      build(false);
      draw(); wake();
    }).observe(hero);
  }

  // ---------- a small robot follows the pointer, driving around everything on the page ----------
  function follower() {
    const canvas = document.createElement("canvas");
    canvas.className = "follower";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    const g = canvas.getContext("2d");
    const css = getComputedStyle(root), color = (name) => css.getPropertyValue("--" + name).trim();
    const INK = color("ink"), BLUE = color("accent"), CARD = color("card"), MUTED = color("muted");
    const SCALE = 0.8;
    const RADIUS = 22;      // nothing on the robot reaches further than this from its centre
    const CLEAR = 25;       // distance the planner keeps from every element
    const STOP = 40;        // parks this far from the pointer in open space
    const PACE = 0.96;      // overall speed
    const LIMIT = 1000;     // ms the robot may keep driving after the pointer reaches an element
    const CELL = 12;        // planning grid, px
    const SIDE = 48;        // the robot may slip off screen this far to get around things

    // every position here is a page position, so the robot stays put when the page scrolls
    const r = { x: 0, y: 0, t: 0, speed: 0 };
    let width = 0, height = 0, frame = 0, last = 0, owed = 0;
    let boxes = [], boxesAt = -1e9, grid = null;
    let pointer = null, stop = STOP, path = null, trail = [], stale = false, stuck = 0, retries = 0, blind = 0;
    let on = [];            // the elements the pointer is on
    let offTitle = true;    // keep off the page title until the visitor sends the robot somewhere
    let deadline = Infinity; // when to be parked, once the pointer is on an element

    // ---- obstacles: the real extent of text, pictures and controls ----
    // not the page title: the robot is allowed to drive through that one
    const TEXT = "h2, h3, h4, p, li, legend, label, caption, .label";
    const BLOCKS = "img, video, .clip, .card, svg, table, button, input, #map, #zoom, .driver";
    function findBoxes() {
      boxesAt = performance.now();
      boxes = [];
      const range = document.createRange();
      const add = (el, b) => {
        if (b.width < 2 || b.height < 2) return;
        // sections that haven't risen into place yet will end up 32px higher
        const rise = el.closest(".rise:not(.in)") ? 32 : 0;
        boxes.push([b.left, b.top + scrollY - rise, b.right, b.bottom + scrollY]);
      };
      document.querySelectorAll(offTitle ? "h1, " + TEXT : TEXT).forEach((el) => {
        range.selectNodeContents(el);
        add(el, range.getBoundingClientRect());
      });
      document.querySelectorAll(BLOCKS).forEach((el) => add(el, el.getBoundingClientRect()));
    }
    const hits = (x, y, gap) => boxes.some((b) =>
      x > b[0] - gap && x < b[2] + gap && y > b[1] - gap && y < b[3] + gap);

    // ---- planning: flood the free space from the robot, then walk back from the best cell ----
    function buildGrid() {
      const left = -SIDE, top = scrollY - SIDE;
      const cols = Math.ceil((width + 2 * SIDE) / CELL), rows = Math.ceil((height + 2 * SIDE) / CELL);
      const blocked = new Uint8Array(cols * rows);
      for (const b of boxes) {
        const c0 = Math.max(0, Math.ceil((b[0] - CLEAR - left) / CELL - 0.5));
        const c1 = Math.min(cols - 1, Math.floor((b[2] + CLEAR - left) / CELL - 0.5));
        const r0 = Math.max(0, Math.ceil((b[1] - CLEAR - top) / CELL - 0.5));
        const r1 = Math.min(rows - 1, Math.floor((b[3] + CLEAR - top) / CELL - 0.5));
        for (let row = r0; row <= r1; row++) blocked.fill(1, row * cols + c0, row * cols + Math.max(c0, c1 + 1));
      }
      grid = { left, top, cols, rows, blocked,
        x: (i) => left + (i % cols + 0.5) * CELL,
        y: (i) => top + (Math.floor(i / cols) + 0.5) * CELL };
    }
    function nearest(x, y, allowed) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < grid.blocked.length; i++) {
        if (!allowed(i)) continue;
        const d = (grid.x(i) - x) ** 2 + (grid.y(i) - y) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }
    const isFree = (i) => !grid.blocked[i];
    const onScreen = (i) => {
      const x = grid.x(i), y = grid.y(i) - scrollY;
      return x > RADIUS && x < width - RADIUS && y > RADIUS && y < height - RADIUS;
    };
    function flood(start) {
      const { cols, rows, blocked } = grid;
      const from = new Int32Array(blocked.length).fill(-1), queue = [start];
      from[start] = start;
      for (let head = 0; head < queue.length; head++) {
        const i = queue[head], c = i % cols, row = (i - c) / cols;
        const free = (dc, dr) => c + dc >= 0 && c + dc < cols && row + dr >= 0 && row + dr < rows &&
          !blocked[i + dc + dr * cols];
        const visit = (n) => { if (from[n] < 0) { from[n] = i; queue.push(n); } };
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (free(dc, dr)) visit(i + dc + dr * cols);
        // diagonals only when both sides are open, so corners aren't clipped
        for (const [dc, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
          if (free(dc, 0) && free(0, dr) && free(dc, dr)) visit(i + dc + dr * cols);
      }
      return from;
    }

    function plan() {
      stale = false;
      if (!pointer) return;
      if (performance.now() - boxesAt > 250) findBoxes();
      buildGrid();
      const px = pointer.x, py = pointer.y;

      // left behind by scrolling: come back in from the nearest edge of the screen
      const y = r.y - scrollY;
      if (y < -SIDE || y > height + SIDE) {
        const goal = nearest(px, py, (i) => isFree(i) && onScreen(i));
        if (goal < 0) { path = null; return; }
        const reach = flood(goal), row = y < 0 ? 0 : grid.rows - 1;
        let entry = nearest(r.x, y < 0 ? grid.top : grid.top + grid.rows * CELL,
          (i) => reach[i] >= 0 && Math.floor(i / grid.cols) === row);
        if (entry < 0) entry = nearest(px, py, (i) => reach[i] >= 0 && !onScreen(i));
        if (entry < 0) entry = goal;
        r.x = grid.x(entry); r.y = grid.y(entry); r.speed = 0;
        r.t = Math.atan2(py - r.y, px - r.x);
        trail = [];
      }

      const start = nearest(r.x, r.y, isFree);
      if (start < 0) { path = null; return; }
      const from = flood(start);
      const goal = nearest(px, py, (i) => from[i] >= 0 && onScreen(i));
      if (goal < 0) { path = null; return; }
      path = [];
      for (let i = goal; ; i = from[i]) { path.push([grid.x(i), grid.y(i)]); if (i === start) break; }
      path.reverse();
      stuck = blind = 0;
    }

    function clearLine(x0, y0, x1, y1) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 5);
      for (let k = 1; k <= n; k++)
        if (hits(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, RADIUS + 1)) return false;
      return true;
    }

    // tell the title where the robot is
    function report(vx, vy) {
      Object.assign(robot, { x: r.x, y: r.y, vx, vy });
      robotMoved();
    }

    // ---- driving ----
    function step() {
      if (!path) return false;
      // ease off over the last 0.35 s, so it is standing still when time is up
      const ease = clamp((deadline - performance.now()) / 350, 0, 1);
      if (ease === 0) { path = null; r.speed = 0; return false; }
      const end = path[path.length - 1];
      const left = Math.hypot(end[0] - r.x, end[1] - r.y);
      const toPointer = pointer ? Math.hypot(pointer.x - r.x, pointer.y - r.y) : Infinity;
      // distance left to brake in: to the end of the path, or to just short of the pointer
      const room = Math.min(left, stop && path.length < 12 ? Math.max(0, toPointer - stop) : Infinity);
      if (room < 1.5 && r.speed < 0.4) { path = null; r.speed = 0; return false; }

      // aim at the furthest point of the path in plain sight
      let aim = 0;
      for (let k = path.length - 1; k > 0; k -= k > 24 ? 4 : 1)
        if (clearLine(r.x, r.y, path[k][0], path[k][1])) { aim = k; break; }
      if (aim > 0) path.splice(0, aim);
      else if (path.length > 1 && Math.hypot(path[0][0] - r.x, path[0][1] - r.y) < 4) path.shift();
      const [ax, ay] = path[0], d = Math.hypot(ax - r.x, ay - r.y);
      // drifted off the line and something is in the way now: plan again from here
      blind = aim === 0 && d > 2 * CELL && !clearLine(r.x, r.y, ax, ay) ? blind + 1 : 0;
      if (blind > 6) { stale = true; blind = 0; }

      let turn = Math.atan2(ay - r.y, ax - r.x) - r.t;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      // turn on the spot for sharp corners, like a tank drive
      const goal = Math.abs(turn) > 0.35 ? 0 : clamp(Math.min(room, Math.max(d, path.length > 1 ? 60 : 0)) * 0.06, 0.15, 10) * Math.cos(turn) * PACE;
      r.speed += (goal - r.speed) * (goal < r.speed ? 0.25 : 0.12);
      r.speed = Math.min(r.speed, 10 * PACE * ease);
      r.t += clamp(turn * 0.25, -0.16, 0.16) * PACE * ease;
      const move = Math.min(r.speed, d), nx = r.x + Math.cos(r.t) * move, ny = r.y + Math.sin(r.t) * move;
      const inside = hits(r.x, r.y, RADIUS), x = r.x, y = r.y;
      // last line of defence: slide along an element rather than onto it
      if (inside || !hits(nx, ny, RADIUS)) { r.x = nx; r.y = ny; }
      else if (!hits(nx, r.y, RADIUS)) r.x = nx;
      else if (!hits(r.x, ny, RADIUS)) r.y = ny;

      stuck = Math.hypot(r.x - x, r.y - y) < 0.05 && Math.abs(turn) < 0.5 ? stuck + 1 : 0;
      if (stuck > 30) {
        if (++retries > 2) { path = null; return false; }
        stale = true;
      }
      report(r.x - x, r.y - y);
      const tail = trail[trail.length - 1];
      if (!tail || Math.hypot(tail[0] - r.x, tail[1] - r.y) > 12) {
        trail.push([r.x, r.y]);
        if (trail.length > 45) trail.shift();
      }
      return true;
    }

    function draw() {
      g.clearRect(0, 0, width, height);
      g.save();
      g.translate(0, -scrollY);
      g.fillStyle = BLUE;
      trail.forEach(([x, y], n) => {
        g.globalAlpha = 0.55 * (n + 1) / trail.length;
        g.fillRect(x - 2, y - 2, 4, 4);
      });
      g.globalAlpha = 1;
      g.translate(r.x, r.y); g.rotate(r.t); g.scale(SCALE, SCALE);
      g.fillStyle = MUTED;
      [[-15, -17], [3, -17], [-15, 12], [3, 12]].forEach(([x, y]) => g.fillRect(x, y, 12, 5));
      g.fillStyle = CARD; g.strokeStyle = INK; g.lineWidth = 2;
      g.fillRect(-17, -12, 34, 24); g.strokeRect(-17, -12, 34, 24);
      g.strokeStyle = BLUE; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(26, 0); g.stroke();
      g.restore();
    }

    function tick(now) {
      frame = 0;
      if (stale) plan();
      let moving = true;
      owed = Math.min(owed + now - last, 70);
      last = now;
      for (; owed >= STEP; owed -= STEP) moving = step();
      if (!moving && (robot.vx || robot.vy)) report(0, 0);
      draw();
      if (moving || stale) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame) { last = performance.now(); owed = STEP; frame = requestAnimationFrame(tick); }
    }
    const go = (e) => {
      if (offTitle || performance.now() - boxesAt > 250) { offTitle = false; findBoxes(); }
      const x = e.clientX, y = e.clientY + scrollY;
      const now = boxes.filter((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
      // still on the same element: keep the spot chosen when the pointer went in
      const same = now.some((b) => on.some((o) =>
        Math.abs(b[0] - o[0]) < 2 && Math.abs(b[2] - o[2]) < 2 && Math.abs(b[3] - o[3]) < 2));
      // the clock starts when the pointer leaves empty space, and only empty space resets it
      if (!now.length) deadline = Infinity;
      else if (!on.length) deadline = performance.now() + LIMIT;
      on = now;
      if (same || performance.now() >= deadline) return;
      pointer = { x, y };
      // go right up to the edge of an element, and right to the pointer inside the title
      stop = now.length || e.target.closest("h1") ? 0 : STOP;
      stale = true; retries = 0;
      wake();
    };

    // capture, so nothing on the page can keep these from arriving
    addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") go(e); }, { passive: true, capture: true });
    // Taps are read from the raw touch, not from "click": iPhones send no click for a tap on
    // plain text. A touch that moves or is held is a scroll or a long press, not a tap.
    let touch = null;
    addEventListener("pointerdown", (e) => {
      touch = e.pointerType !== "mouse" && e.isPrimary ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    }, { passive: true, capture: true });
    addEventListener("pointerup", (e) => {
      if (touch && e.isPrimary && e.timeStamp - touch.at < 600 &&
        Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < 12) go(e);
      touch = null;
    }, { passive: true, capture: true });
    addEventListener("pointercancel", () => { touch = null; }, { passive: true, capture: true });
    // scrolling leaves the robot behind on its part of the page until the pointer next moves
    addEventListener("scroll", () => { stale = false; on = []; wake(); }, { passive: true });

    function size() {
      const ratio = window.devicePixelRatio || 1;
      width = root.clientWidth; height = innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    // put the robot down in the free space nearest to a spot
    function place(x, y, allowed) {
      findBoxes(); buildGrid();
      const i = nearest(x, y, (n) => isFree(n) && (!allowed || allowed(n)));
      if (i >= 0) { r.x = grid.x(i); r.y = grid.y(i); }
    }
    addEventListener("resize", () => {
      size(); path = null; trail = [];
      place(r.x, r.y);
      draw();
    });

    // carry on from the same spot after changing page
    const KEY = "robot";
    addEventListener("pagehide", () => {
      try { sessionStorage.setItem(KEY, JSON.stringify([r.x, r.y - scrollY, r.t])); } catch (e) { /* storage is off */ }
    });
    size();
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* storage is off */ }
    if (finePointer && saved && saved.every(Number.isFinite)) {
      place(saved[0], scrollY + saved[1], onScreen);
      r.t = saved[2];
    } else {
      const floor = document.querySelector(".hero").getBoundingClientRect().bottom - 30;
      place(-SIDE, floor + scrollY);
      pointer = { x: width * 0.72, y: floor + scrollY }; stop = 0; stale = true;
    }
    draw(); wake();
  }

  // ---------- sections rise in as they enter the screen ----------
  function reveals() {
    const groups = [".about-sim > p", ".vex-intro", ".card", ".next", ".project", ".project figure", ".clip"];
    const observer = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, n) => {
        e.target.style.transitionDelay = Math.min(n, 4) * 80 + "ms";
        e.target.classList.add("in");
        observer.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -6% 0px" });
    document.querySelectorAll(groups.join(",")).forEach((el) => {
      // anything already on screen stays put
      if (el.getBoundingClientRect().top < innerHeight) return;
      el.classList.add("rise");
      observer.observe(el);
    });
  }

  // ---------- a robot drives along each divider line as the page scrolls ----------
  function drivers() {
    const strips = [...document.querySelectorAll(".track")].map((strip) => {
      const robot = document.createElement("span");
      robot.className = "driver";
      strip.append(robot);
      return { strip, robot };
    });
    let queued = false;
    const place = () => {
      queued = false;
      for (const { strip, robot } of strips) {
        const box = strip.getBoundingClientRect();
        if (box.bottom < -40 || box.top > innerHeight + 40) continue;
        // from the strip appearing until it leaves, or until the page runs out
        const top = box.top + scrollY, enter = Math.max(0, top - innerHeight);
        const end = Math.min(top, document.documentElement.scrollHeight - innerHeight);
        const progress = end - enter > 20 ? clamp((scrollY - enter) / (end - enter), 0, 1) : 0.5;
        robot.style.transform = `translateX(${progress * (box.width - 46)}px)`;
      }
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    place();
  }

  // ---------- ring around the mouse pointer ----------
  function cursor() {
    const ring = document.createElement("div");
    ring.className = "ring";
    ring.setAttribute("aria-hidden", "true");
    document.body.append(ring);
    let x = 0, y = 0, tx = 0, ty = 0, frame = 0, shown = false;
    const follow = () => {
      x += (tx - x) * 0.25; y += (ty - y) * 0.25;
      ring.style.transform = `translate(${x}px, ${y}px)`;
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.2 ? requestAnimationFrame(follow) : 0;
    };
    addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      tx = e.clientX; ty = e.clientY;
      const over = e.target.closest ? e.target : document.body;
      // the map and the sliders need a clear view of the pointer
      const show = !over.closest("#map, input, video");
      if (!shown && show) { x = tx; y = ty; }
      shown = show;
      ring.classList.toggle("on", show);
      ring.classList.toggle("big", Boolean(over.closest("a, button, label")));
      if (!frame) frame = requestAnimationFrame(follow);
    }, { passive: true });
    document.documentElement.addEventListener("mouseleave", () => { shown = false; ring.classList.remove("on"); });
  }

  root.classList.add("motion");
  reveals();
  drivers();
  follower();
  if (finePointer) cursor();
  // the heading font has to be loaded before it can be sampled
  document.fonts.load('700 100px "Hanken Grotesk"', "Kenny Shi").then(header, header);
})();
