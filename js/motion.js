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

  // ---------- a small robot fetches whatever is clicked, driving around everything on the page ----------
  // The planning and driving are in planner.js. This part tells it what's on the page.
  function follower() {
    const canvas = document.createElement("canvas");
    canvas.className = "follower";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    const g = canvas.getContext("2d");
    const css = getComputedStyle(root), color = (name) => css.getPropertyValue("--" + name).trim();
    const COLORS = { ink: color("ink"), accent: color("accent"), card: color("card"), muted: color("muted") };
    const { RADIUS, CELL } = Planner;
    const SIDE = 48;        // the robot may slip off screen this far to get around things

    // every position here is a page position, so the robot stays put when the page scrolls
    const PACE = 0.96, STROLL = 0.3;        // speed when sent somewhere, and when wandering
    const r = new Planner.Robot(PACE);
    let width = 0, height = 0, frame = 0, last = 0, owed = 0;
    let boxes = [], boxesAt = -1e9, grid = null;
    let pointer = null;     // where it is going
    let errand = null;      // the link or button it is on its way to open
    let rush = 1;           // steps per frame: more on long trips, so nobody waits long for a link
    let rings = [];         // circles spreading out from things that were clicked or opened
    let offTitle = true;    // keep off the page title until the visitor sends the robot somewhere

    // ---- obstacles: the real extent of text, pictures and controls ----
    // not the page title: the robot is allowed to drive through that one
    // #bench is the whole simulator: one obstacle, with its own controls
    const TEXT = "h2, h3, h4, p, li, legend, label, caption, figcaption, .label";
    const BLOCKS = "img, video, .clip, .card, svg, table, button, input, #bench, #plan, .driver";
    function findBoxes() {
      boxesAt = performance.now();
      boxes = [];
      const range = document.createRange();
      const add = (el, b) => {
        if (b.width < 2 || b.height < 2) return;
        // a section still rising into place: keep clear of where it is now and where it will end up
        const rising = el.closest(".rise");
        const rise = rising ? Math.max(0, new DOMMatrix(getComputedStyle(rising).transform).m42) : 0;
        boxes.push([b.left, b.top + scrollY - rise, b.right, b.bottom + scrollY]);
      };
      document.querySelectorAll(offTitle ? "h1, " + TEXT : TEXT).forEach((el) => {
        range.selectNodeContents(el);
        add(el, range.getBoundingClientRect());
      });
      document.querySelectorAll(BLOCKS).forEach((el) => add(el, el.getBoundingClientRect()));
    }

    const buildGrid = () => {
      grid = Planner.makeGrid(boxes, -SIDE, scrollY - SIDE, width + 2 * SIDE, height + 2 * SIDE);
    };
    const nearest = (x, y, allowed) => Planner.nearest(grid, x, y, allowed);
    const isFree = (i) => !grid.blocked[i];
    const onScreen = (i) => {
      const x = grid.x(i), y = grid.y(i) - scrollY;
      return x > RADIUS && x < width - RADIUS && y > RADIUS && y < height - RADIUS;
    };
    // the best square to park on next to an element: close to its edge, on the side that's quickest to reach
    function beside(box, from, order) {
      const steps = new Int32Array(from.length);
      let best = -1, bestCost = Infinity;
      for (const i of order) {
        if (from[i] !== i) steps[i] = steps[from[i]] + 1;
        if (!onScreen(i)) continue;
        const x = grid.x(i), y = grid.y(i);
        const gap = Math.hypot(Math.max(box[0] - x, 0, x - box[2]), Math.max(box[1] - y, 0, y - box[3]));
        const cost = 40 * gap + CELL * steps[i];
        if (cost < bestCost) { bestCost = cost; best = i; }
      }
      return best;
    }
    function plan() {
      r.stale = false;
      if (!pointer) return;
      if (performance.now() - boxesAt > 250) findBoxes();
      buildGrid();
      const px = pointer.x, py = pointer.y;

      // left behind by scrolling: come back in from the nearest edge of the screen
      const y = r.y - scrollY;
      if (y < -SIDE || y > height + SIDE) {
        const goal = nearest(px, py, (i) => isFree(i) && onScreen(i));
        if (goal < 0) { r.path = null; return; }
        const reach = Planner.search(grid, goal).from, row = y < 0 ? 0 : grid.rows - 1;
        let entry = nearest(r.x, y < 0 ? grid.top : grid.top + grid.rows * CELL,
          (i) => reach[i] >= 0 && Math.floor(i / grid.cols) === row);
        if (entry < 0) entry = nearest(px, py, (i) => reach[i] >= 0 && !onScreen(i));
        if (entry < 0) entry = goal;
        r.x = grid.x(entry); r.y = grid.y(entry); r.speed = 0;
        r.t = Math.atan2(py - r.y, px - r.x);
        r.trail = [];
      }

      const start = nearest(r.x, r.y, isFree);
      if (start < 0) { r.path = null; return; }
      const { from, order } = Planner.search(grid, start);
      const goal = errand ? beside(errand.box, from, order) : nearest(px, py, (i) => from[i] >= 0 && onScreen(i));
      if (goal < 0) { r.path = null; return; }
      const path = Planner.route(grid, from, goal);
      r.follow(path);
      if (wandering) { rush = 1; return; }
      // about a second to reach a link, however far away it is
      let length = 0;
      for (let k = 1; k < path.length; k++) length += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
      rush = clamp(Math.ceil((length / (10 * PACE) + 40) / 60), 1, errand ? 4 : 1);
    }

    // tell the title where the robot is
    function report(vx, vy) {
      Object.assign(robot, { x: r.x, y: r.y, vx, vy });
      robotMoved();
    }

    function step() {
      const { x, y } = r;
      const moving = errand && errand.facing ? face() : r.step(boxes, pointer);
      if (moving) report(r.x - x, r.y - y);
      return moving;
    }

    function draw() {
      g.clearRect(0, 0, width, height);
      g.save();
      g.translate(0, -scrollY);
      const now = performance.now();
      rings = rings.filter((o) => now - o.at < o.time);
      g.strokeStyle = COLORS.accent; g.lineWidth = 2;
      for (const o of rings) {
        const t = clamp((now - o.at) / o.time, 0, 1);
        g.globalAlpha = 1 - t;
        g.beginPath(); g.arc(o.x, o.y, o.size * (1 - (1 - t) ** 3), 0, 2 * Math.PI); g.stroke();
      }
      g.globalAlpha = 1;
      r.draw(g, COLORS);
      g.restore();
    }

    function tick(now) {
      frame = 0;
      if (r.stale) plan();
      let moving = true;
      owed = Math.min(owed + now - last, 70);
      last = now;
      for (; owed >= STEP; owed -= STEP)
        for (let k = 0; k < rush && moving; k++) moving = step();
      if (!moving && !r.stale && errand) moving = arrive();
      if (!moving && (robot.vx || robot.vy)) report(0, 0);
      draw();
      if (!frame && (moving || r.stale || rings.length)) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame) { last = performance.now(); owed = STEP; frame = requestAnimationFrame(tick); }
    }

    // ---- left alone for a bit, it wanders around the empty parts of the screen ----
    const BORED = 4000;     // ms after a click or a new page before it sets off
    const SETTLE = 500;     // ms after scrolling stops before it comes back on screen
    let wanderAt = performance.now() + BORED, wandering = false;
    let settling = 0;       // timer that runs out once scrolling has stopped
    // the visitor clicked something: stop wandering and wait again
    function awake() {
      wanderAt = performance.now() + BORED;
      if (!wandering) return;
      wandering = false;
      r.pace = PACE;
      r.stale = false; r.path = null;
    }
    function wander() {
      if (document.hidden || settling || performance.now() < wanderAt || errand || r.path || r.stale) return;
      if (document.querySelector(".clip.playing")) return;    // don't distract from a video
      findBoxes(); buildGrid();
      const spots = [];
      for (let i = 0; i < grid.blocked.length; i++) {
        const d = Math.hypot(grid.x(i) - r.x, grid.y(i) - r.y);
        if (isFree(i) && onScreen(i) && d > 120) spots.push(i);
      }
      wanderAt = performance.now() + 1500 + 2500 * Math.random();
      if (!spots.length) return;
      const spot = spots[Math.floor(Math.random() * spots.length)];
      wandering = true;
      r.pace = STROLL;
      pointer = { x: grid.x(spot), y: grid.y(spot) };
      r.stale = true; r.retries = 0;
      wake();
    }
    setInterval(wander, 100);
    // scrolling doesn't interrupt it, but if that left it or its destination off screen, pick a new trip
    function settled() {
      settling = 0;
      if (errand) return;
      const seen = (y) => y - scrollY > RADIUS && y - scrollY < height - RADIUS;
      if (seen(r.y) && !(wandering && r.path && !seen(pointer.y))) return;
      r.halt(); r.stale = false;
      wanderAt = 0;
      wander();
    }

    // ---- clicking something sends the robot over to open it ----
    const ring = (x, y, size, time, wait = 0) => rings.push({ x, y, size, time, at: performance.now() + wait });
    const PATIENCE = 2500;  // ms before the thing opens anyway, wherever the robot has got to
    let opening = false;    // true while the robot does the click itself

    // it parks beside the thing, never on it, and turns to face it before opening it
    function face() {
      let turn = Math.atan2(errand.y - r.y, errand.x - r.x) - r.t;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      r.t += clamp(turn * 0.3, -0.25, 0.25);
      return Math.abs(turn) > 0.08;
    }
    // called when the robot has stopped. Returns true if there is still something to do
    function arrive() {
      if (errand.facing) { open(); return false; }
      errand.facing = true;
      rush = 1;
      return true;
    }
    function open() {
      if (!errand) return;
      const { el, x, y, timer } = errand;
      clearTimeout(timer);
      errand = null;
      r.halt();
      ring(x, y, 46, 420); ring(x, y, 80, 520, 60);
      wake();
      wanderAt = performance.now() + BORED;
      // the next page opens out of this spot: see transition.js
      if (el.href && el.origin === location.origin && el.pathname !== location.pathname) {
        try { sessionStorage.setItem("open", JSON.stringify([x, y - scrollY, Date.now()])); } catch (e) { /* storage is off */ }
      }
      setTimeout(() => {
        opening = true;
        el.click();
        opening = false;
      }, 100);
    }

    addEventListener("click", (e) => {
      // keyboard clicks (detail 0) and new-tab clicks work straight away
      if (opening || e.detail === 0 || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const el = e.target.closest("a[href], button");
      // the simulator, the planning demo and a playing video need to answer at once
      if (!(el && el.matches("a")) && e.target.closest("#bench, #plan, .clip.playing, input, label")) return;
      if (!el && String(getSelection())) return;      // selecting text, not clicking
      if (el) { e.preventDefault(); e.stopImmediatePropagation(); }
      if (errand) {
        // clicked again on the way there: don't make them wait
        if (errand.el === el) { open(); return; }
        clearTimeout(errand.timer);
      }
      awake();
      offTitle = false;
      let x = e.clientX, y = e.clientY + scrollY;
      errand = null;
      if (el) {
        // go to the element, wherever on it the click was: aim for the middle of the part on screen
        const b = el.getBoundingClientRect();
        const box = [Math.max(b.left, 0), Math.max(b.top, 0) + scrollY,
          Math.min(b.right, width), Math.min(b.bottom, height) + scrollY];
        x = (box[0] + box[2]) / 2; y = (box[1] + box[3]) / 2;
        errand = { el, box, x, y, timer: setTimeout(open, PATIENCE) };
      }
      ring(x, y, 22, 380);
      findBoxes();
      pointer = { x, y };
      r.stale = true; r.retries = 0;
      wake();
    }, true);
    // back to a page the browser kept: forget what was going on when it was left
    addEventListener("pageshow", (e) => {
      if (!e.persisted) return;
      if (errand) clearTimeout(errand.timer);
      errand = null; rings = []; r.halt(); r.stale = false;
      awake(); draw();
    });

    // scrolling leaves the robot behind on its part of the page, until the scrolling stops
    addEventListener("scroll", () => {
      if (!errand && !wandering) r.stale = false;
      clearTimeout(settling);
      settling = setTimeout(settled, SETTLE);
      wake();
    }, { passive: true });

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
      size(); r.path = null; r.trail = [];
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
    if (saved && saved.every(Number.isFinite)) {
      place(saved[0], scrollY + saved[1], onScreen);
      r.t = saved[2];
    } else {
      const floor = document.querySelector(".hero").getBoundingClientRect().bottom - 30;
      place(-SIDE, floor + scrollY);
      pointer = { x: width * 0.72, y: floor + scrollY }; r.stale = true;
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

  root.classList.add("motion");
  reveals();
  drivers();
  if (finePointer) follower();       // phones open things straight away
  // the heading font has to be loaded before it can be sampled
  document.fonts.load('700 100px "Hanken Grotesk"', "Kenny Shi").then(header, header);
})();
