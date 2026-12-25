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
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

  // ---------- header: page title made of particles ----------
  function header() {
    const hero = document.querySelector(".hero");
    const title = hero.querySelector("h1");
    const canvas = hero.querySelector("canvas");
    const g = canvas.getContext("2d");
    const css = getComputedStyle(root), color = (name) => css.getPropertyValue("--" + name).trim();
    const INK = color("ink"), BLUE = color("accent"), ACCENTS = [BLUE, color("guess"), color("solo"), INK];
    let width = 0, height = 0, dot = 3, particles = [], pointer = null;
    let frame = 0, last = 0, visible = true;

    // sample the real heading, so the particles sit exactly on the text
    function build(scatter) {
      const box = hero.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
      width = box.width; height = box.height;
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
      const old = particles;
      particles = [];
      for (let y = 0; y < h; y += dot) {
        for (let x = 0; x < w; x += dot) {
          if (alpha[4 * (Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)) + 3] < 110) continue;
          const hx = text.left - box.left + x, hy = text.top - box.top + y;
          particles.push({ hx, hy, x: hx, y: hy, vx: 0, vy: 0,
            pull: 0.035 + 0.04 * Math.random(), color: ACCENTS[particles.length % 4] });
        }
      }
      if (scatter) burst(size * 0.9, 0);
      else if (!old.length) burst(0, 0);
    }

    function burst(spread, kick) {
      for (const p of particles) {
        const a = Math.random() * 2 * Math.PI, r = Math.sqrt(-2 * Math.log(1 - Math.random()));
        p.x += Math.cos(a) * r * spread;
        p.y += Math.sin(a) * r * spread * 0.6;
        p.vx += Math.cos(a) * r * kick;
        p.vy += Math.sin(a) * r * kick;
      }
    }

    // returns true while anything is still moving
    function step() {
      let moving = false;
      const reach = clamp(title.offsetHeight * 0.55, 34, 70);
      for (const p of particles) {
        if (pointer) {
          const dx = p.x - pointer.x, dy = p.y - pointer.y, d = Math.hypot(dx, dy);
          if (d < reach && d > 0) {
            const push = (1 - d / reach) * 3.2;
            p.vx += (dx / d) * push; p.vy += (dy / d) * push;
          }
        }
        p.vx = (p.vx + (p.hx - p.x) * p.pull) * 0.82;
        p.vy = (p.vy + (p.hy - p.y) * p.pull) * 0.82;
        p.x += p.vx; p.y += p.vy;
        if (Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(p.hx - p.x) + Math.abs(p.hy - p.y) > 0.08) moving = true;
        else { p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; }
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
      let moving = true, steps = clamp(Math.round((now - last) / 16.7), 0, 4);
      if (steps) last = now;
      while (steps-- > 0) moving = step();
      draw();
      if (moving && visible) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame && visible) { last = performance.now() - 17; frame = requestAnimationFrame(tick); }
    }

    const local = (e) => {
      const box = hero.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    hero.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      pointer = local(e);
      wake();
    });
    hero.addEventListener("pointerleave", () => { pointer = null; wake(); });
    hero.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      if (e.target === title) burst(0, 13);
      wake();
    });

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

  // ---------- a small robot follows the pointer anywhere on the page ----------
  function follower() {
    const canvas = document.createElement("canvas");
    canvas.className = "follower";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    const g = canvas.getContext("2d");
    const css = getComputedStyle(root), color = (name) => css.getPropertyValue("--" + name).trim();
    const INK = color("ink"), BLUE = color("accent"), CARD = color("card"), MUTED = color("muted");
    const STOP = 60;                       // parks this far from the pointer, so it never covers it
    let width = 0, height = 0, frame = 0, last = 0, lastScroll = scrollY;
    const r = { x: -40, y: 0, t: 0, speed: 0 };
    let target = null, trail = [];         // screen positions

    function size() {
      const ratio = window.devicePixelRatio || 1;
      width = root.clientWidth; height = innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    function step() {
      if (!target) return false;
      const dx = target.x - r.x, dy = target.y - r.y, d = Math.hypot(dx, dy);
      const far = d > target.stop;
      const turn = Math.atan2(Math.sin(Math.atan2(dy, dx) - r.t), Math.cos(Math.atan2(dy, dx) - r.t));
      // slow down to turn, like a real drivetrain
      const goal = far ? clamp((d - target.stop) * 0.05, 0.8, 10) * Math.max(0.1, Math.cos(turn)) : 0;
      r.speed += (goal - r.speed) * 0.14;
      if (far) r.t += clamp(turn * 0.16, -0.13, 0.13);
      r.x += Math.cos(r.t) * r.speed;
      r.y += Math.sin(r.t) * r.speed;
      const tail = trail[trail.length - 1];
      if (!tail || Math.hypot(tail[0] - r.x, tail[1] - r.y) > 12) {
        trail.push([r.x, r.y]);
        if (trail.length > 45) trail.shift();
      }
      return far || r.speed > 0.05;
    }

    function draw() {
      g.clearRect(0, 0, width, height);
      g.fillStyle = BLUE;
      trail.forEach(([x, y], n) => {
        g.globalAlpha = 0.55 * (n + 1) / trail.length;
        g.fillRect(x - 2, y - 2, 4, 4);
      });
      g.globalAlpha = 1;
      g.save();
      g.translate(r.x, r.y); g.rotate(r.t);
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
      let moving = true, steps = clamp(Math.round((now - last) / 16.7), 0, 4);
      if (steps) last = now;
      while (steps-- > 0) moving = step();
      draw();
      if (moving) frame = requestAnimationFrame(tick);
    }
    function wake() {
      if (!frame) { last = performance.now() - 17; frame = requestAnimationFrame(tick); }
    }
    const go = (e) => {
      target = { x: e.clientX, y: e.clientY, stop: STOP };
      // left behind by scrolling: come back in from the nearest edge, not from far away
      if (r.y < -50 || r.y > height + 50) {
        r.y = r.y < 0 ? -50 : height + 50;
        r.t = Math.atan2(target.y - r.y, target.x - r.x);
        trail = [];
      }
      wake();
    };

    // capture, so nothing on the page can keep these from arriving
    addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") go(e); }, { passive: true, capture: true });
    addEventListener("click", (e) => { if (e.pointerType === "touch" || e.pointerType === "pen") go(e); }, true);
    addEventListener("scroll", () => {
      const moved = scrollY - lastScroll;
      lastScroll = scrollY;
      // robot, trail and destination all belong to the page, so they scroll away with it
      trail.forEach((p) => { p[1] -= moved; });
      r.y -= moved;
      if (target) target.y -= moved;
      wake();
    }, { passive: true });
    addEventListener("resize", () => {
      size();
      if (finePointer) { r.x = Math.min(r.x, width - 30); r.y = Math.min(r.y, height - 30); }
      draw(); wake();
    });

    // carry on from the same spot after changing page
    const KEY = "robot";
    addEventListener("pagehide", () => {
      try { sessionStorage.setItem(KEY, JSON.stringify([r.x, r.y, r.t])); } catch (e) { /* storage is off */ }
    });
    size();
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* storage is off */ }
    if (finePointer && saved && saved.every(Number.isFinite)) {
      r.x = clamp(saved[0], 0, width); r.y = clamp(saved[1], 0, height); r.t = saved[2];
    } else {
      const floor = document.querySelector(".hero").getBoundingClientRect().bottom - 34;
      r.y = floor;
      target = { x: width * (width > 900 ? 0.72 : 0.8), y: floor, stop: 12 };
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
      ring.classList.toggle("big", Boolean(over.closest("a, button, label, h1")));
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
