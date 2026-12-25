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
    const STOP = 40;        // parks this far from the pointer in open space
    const LIMIT = 1000;     // ms the robot keeps following after the pointer reaches an element
    const REST = 1000;      // ms it then stands still before wandering off, if the pointer is still there
    const SIDE = 48;        // the robot may slip off screen this far to get around things

    // every position here is a page position, so the robot stays put when the page scrolls
    const PACE = 0.96, STROLL = 0.3;        // speed when following the pointer, and when wandering
    const r = new Planner.Robot(PACE);
    let width = 0, height = 0, frame = 0, last = 0, owed = 0;
    let boxes = [], boxesAt = -1e9, grid = null;
    let pointer = null, stop = STOP;
    let on = [];            // the elements the pointer is on
    let offTitle = true;    // keep off the page title until the visitor sends the robot somewhere
    let deadline = Infinity; // when to be parked, once the pointer is on an element

    // ---- obstacles: the real extent of text, pictures and controls ----
    // not the page title: the robot is allowed to drive through that one
    // #bench is the whole simulator: one obstacle, so the robot stays put while the pointer moves between its parts
    const TEXT = "h2, h3, h4, p, li, legend, label, caption, figcaption, .label";
    const BLOCKS = "img, video, .clip, .card, svg, table, button, input, #bench, #plan, .driver";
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

    const buildGrid = () => {
      grid = Planner.makeGrid(boxes, -SIDE, scrollY - SIDE, width + 2 * SIDE, height + 2 * SIDE);
    };
    const nearest = (x, y, allowed) => Planner.nearest(grid, x, y, allowed);
    const isFree = (i) => !grid.blocked[i];
    const onScreen = (i) => {
      const x = grid.x(i), y = grid.y(i) - scrollY;
      return x > RADIUS && x < width - RADIUS && y > RADIUS && y < height - RADIUS;
    };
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
      const { from } = Planner.search(grid, start);
      const goal = nearest(px, py, (i) => from[i] >= 0 && onScreen(i));
      if (goal < 0) { r.path = null; return; }
      r.follow(Planner.route(grid, from, goal));
    }

    // tell the title where the robot is
    function report(vx, vy) {
      Object.assign(robot, { x: r.x, y: r.y, vx, vy });
      robotMoved();
    }

    function step() {
      // ease off over the last 0.35 s, so it is standing still when time is up
      const ease = wandering ? 1 : clamp((deadline - performance.now()) / 350, 0, 1), { x, y } = r;
      const moving = r.step(boxes, pointer, stop, ease);
      if (moving) report(r.x - x, r.y - y);
      return moving;
    }

    function draw() {
      g.clearRect(0, 0, width, height);
      g.save();
      g.translate(0, -scrollY);
      r.draw(g, COLORS);
      g.restore();
    }

    function tick(now) {
      frame = 0;
      if (r.stale) plan();
      let moving = true;
      owed = Math.min(owed + now - last, 70);
      last = now;
      for (; owed >= STEP; owed -= STEP) moving = step();
      if (!moving && (robot.vx || robot.vy)) report(0, 0);
      draw();
      if (moving || r.stale) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame) { last = performance.now(); owed = STEP; frame = requestAnimationFrame(tick); }
    }

    // ---- left alone for a bit, it wanders around the empty parts of the screen ----
    const BORED = 4000;     // ms without any input before it sets off
    let wanderAt = performance.now() + BORED, wandering = false;
    // the visitor is back: finish wandering and wait again
    function awake() {
      wanderAt = performance.now() + BORED;
      if (!wandering) return;
      wandering = false;
      r.pace = PACE;
      r.stale = false; r.path = null;
      on = [];              // so the pointer counts as arriving afresh wherever it is
    }
    function wander() {
      if (document.hidden || performance.now() < wanderAt || r.path || r.stale) return;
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
      stop = 0;
      r.stale = true; r.retries = 0;
      wake();
    }
    setInterval(wander, 100);
    // pointer moves are handled in go()
    ["scroll", "keydown"].forEach((type) => addEventListener(type, awake, { passive: true }));

    const go = (e) => {
      if (offTitle || performance.now() - boxesAt > 250) { offTitle = false; findBoxes(); }
      const x = e.clientX, y = e.clientY + scrollY;
      const now = boxes.filter((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
      // the clock starts when the pointer leaves empty space, and only empty space resets it:
      // follow for LIMIT, stand still for REST, then wander until the pointer is back in the open
      if (!now.length) { awake(); deadline = Infinity; }
      else if (!on.length) {
        awake();
        deadline = performance.now() + LIMIT;
        wanderAt = deadline + REST;
      }
      on = now;
      if (performance.now() >= deadline) return;
      pointer = { x, y };
      // go right up to the edge of an element, and right to the pointer inside the title
      stop = now.length || e.target.closest("h1") ? 0 : STOP;
      r.stale = true; r.retries = 0;
      wake();
    };

    // capture, so nothing on the page can keep these from arriving
    addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") go(e); }, { passive: true, capture: true });
    // scrolling leaves the robot behind on its part of the page until the pointer next moves
    addEventListener("scroll", () => { r.stale = false; on = []; wake(); }, { passive: true });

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
      pointer = { x: width * 0.72, y: floor + scrollY }; stop = 0; r.stale = true;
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
  if (finePointer) follower();       // there is no pointer to follow on a phone
  // the heading font has to be loaded before it can be sampled
  document.fonts.load('700 100px "Hanken Grotesk"', "Kenny Shi").then(header, header);
})();
