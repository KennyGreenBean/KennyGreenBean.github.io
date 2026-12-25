/* sim.js: drawing and controls for the simulator. The maths is in ekf.js. */
(function () {
  "use strict";
  const E = window.EKF;
  const $ = (id) => document.getElementById(id);
  const map = $("map"), zoom = $("zoom");
  const sliders = ["heading", "gx", "gy", "gh", "nd", "na"].map($);
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue("--" + name).trim();
  const COLORS = { truth: color("truth"), guess: color("guess"), solo: color("solo"), ekf: color("ekf") };
  const DASH = { truth: [], guess: [2, 4], solo: [7, 4], ekf: [] };
  const HALF_W = 10, HALF_H = 7;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const sensors = E.defaultSensors();
  // step = how many readings are used; null means all of them
  const state = { x: E.TRUE_POSE[0], y: E.TRUE_POSE[1], seed: 0, step: null };
  let scene = null;    // everything the last calculation produced
  let shown = null;    // the EKF estimate on screen (animates between steps)
  let animation = 0;

  // ---------- calculate ----------
  const setup = () => ({
    truth: [state.x, state.y, E.rad(+$("heading").value)],
    guessError: [+$("gx").value, +$("gy").value, E.rad(+$("gh").value)],
    enabled: [$("front").checked, $("rear").checked],
  });

  function calculate() {
    sensors.forEach((s) => { s.rangeNoise = +$("nd").value; s.bearingNoise = E.rad(+$("na").value); });
    const { truth, guessError, enabled } = setup();
    const { readings, guess } = E.simulate(truth, guessError, sensors, enabled, state.seed);
    if (state.step !== null) state.step = Math.min(state.step, readings.length);
    const count = state.step === null ? readings.length : state.step;
    const used = readings.slice(0, count);
    const [soloPose, soloP] = E.locateWithoutGuess(used, sensors);
    const [pose, P] = E.correct(guess, E.START_UNCERTAINTY, used, sensors);
    scene = { truth, guess, enabled, readings, count,
      solo: E.pinnedDown(soloP) ? { pose: soloPose, P: soloP } : null,
      ekf: { pose, P } };
  }

  // ---------- draw ----------
  function prepare(canvas) {
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const g = canvas.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    return { g, w, h };
  }

  function drawView(canvas, centre, width) {
    const { g, w, h } = prepare(canvas);
    if (!w) return;
    const k = w / width;                                   // pixels per metre
    const X = (x) => w / 2 + (x - centre[0]) * k;
    const Y = (y) => h / 2 - (y - centre[1]) * k;
    const close = width < 10;
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(X(x1), Y(y1)); g.lineTo(X(x2), Y(y2)); g.stroke(); };

    // 1 m grid as tile seams, then white tape through the middle of the field
    const grid = close ? 1 : 2;
    g.lineWidth = 1;
    g.strokeStyle = "#54575b";
    for (let x = -14; x <= 14; x += grid) line(x, -12, x, 12);
    for (let y = -12; y <= 12; y += grid) line(-14, y, 14, y);
    g.strokeStyle = "rgba(244,244,241,.5)";
    g.lineWidth = Math.max(1.5, 0.05 * k);
    line(-0.1, -7, -0.1, 7); line(0.1, -7, 0.1, 7);

    const { truth, guess, readings, count, enabled, solo } = scene;
    const body = E.makeTransform(...truth);
    const spots = sensors.map((s) => E.transformPoint(body, [s.x, s.y]));

    // view cones
    sensors.forEach((s, i) => {
      if (!enabled[i]) return;
      const facing = -(truth[2] + s.theta), [sx, sy] = spots[i];
      g.fillStyle = "rgba(255,255,255,.09)";
      g.beginPath();
      g.moveTo(X(sx), Y(sy));
      g.arc(X(sx), Y(sy), s.maxRange * k, facing - s.fov / 2, facing + s.fov / 2);
      g.fill();
    });

    // sight lines: used readings are solid, unused ones are faint
    readings.forEach(([i, j], n) => {
      const latest = state.step !== null && n === count - 1;
      g.strokeStyle = latest ? COLORS.ekf : n < count ? "rgba(255,255,255,.7)" : "rgba(255,255,255,.28)";
      g.lineWidth = latest ? 3 : 1;
      g.setLineDash(n < count ? [] : [2, 5]);
      line(...spots[i], ...E.LANDMARKS[j]);
    });
    g.setLineDash([]);

    // landmarks
    const size = clamp(0.24 * k, 5, 14);
    g.font = "600 " + Math.round(clamp(0.42 * k, 11, 16)) + "px Barlow, sans-serif";
    E.LANDMARKS.forEach(([lx, ly], j) => {
      const x = X(lx), y = Y(ly);
      g.fillStyle = "#6fb4ff";
      g.beginPath(); g.moveTo(x, y - size); g.lineTo(x + size, y + size * 0.8); g.lineTo(x - size, y + size * 0.8); g.fill();
      g.fillStyle = "#fff";
      const right = x + size + 16 > w;
      g.textAlign = right ? "right" : "left";
      g.fillText(j, right ? x - size - 3 : x + size + 3, y + 5);
    });

    const thick = close ? 3 : 2;
    const ellipse = (pose, P, name) => {
      const e = E.ellipse95(P);
      g.strokeStyle = COLORS[name]; g.lineWidth = thick - 0.5; g.setLineDash([2, 4]);
      g.beginPath(); g.ellipse(X(pose[0]), Y(pose[1]), e.major * k, e.minor * k, -e.angle, 0, 2 * Math.PI);
      g.globalAlpha = 0.14; g.fillStyle = COLORS[name]; g.fill();
      g.globalAlpha = 1; g.stroke();
    };
    const marker = (pose, name) => {
      const [x, y, t] = pose;
      g.strokeStyle = COLORS[name]; g.lineWidth = thick; g.setLineDash(DASH[name]);
      // a small dot, so it can't be mistaken for (or hide) the 95% ellipse
      g.fillStyle = COLORS[name];
      g.beginPath(); g.arc(X(x), Y(y), close ? 6 : 3.5, 0, 2 * Math.PI); g.fill();
      line(x, y, x + 0.6 * Math.cos(t), y + 0.6 * Math.sin(t));
    };

    // the real robot, seen from above
    g.save();
    g.translate(X(truth[0]), Y(truth[1]));
    g.rotate(-truth[2]);
    g.scale(k, k);
    g.fillStyle = "#17181a";
    [[-0.27, -0.3], [0.05, -0.3], [-0.27, 0.22], [0.05, 0.22]].forEach(([a, b]) => g.fillRect(a, b, 0.22, 0.08));
    g.fillStyle = "rgba(255,255,255,.3)"; g.strokeStyle = COLORS.truth; g.lineWidth = thick / k;
    g.beginPath(); g.rect(-0.3, -0.22, 0.6, 0.44); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0.6, 0); g.stroke();
    g.restore();
    sensors.forEach((s, i) => {
      if (!enabled[i]) return;
      const r = close ? 5 : 2.5;
      g.fillStyle = "#fff"; g.fillRect(X(spots[i][0]) - r, Y(spots[i][1]) - r, 2 * r, 2 * r);
    });

    if (solo) ellipse(solo.pose, solo.P, "solo");
    ellipse(shown.pose, shown.P, "ekf");
    marker(guess, "guess");
    if (solo) marker(solo.pose, "solo");
    marker(shown.pose, "ekf");
    g.setLineDash([]);
  }

  function draw() {
    drawView(map, [0, 0], 2 * HALF_W);
    drawView(zoom, scene.truth, 4);
  }

  // ---------- text ----------
  const metres = (v) => v.toFixed(2) + " m";
  const degrees = (r) => E.deg(r).toFixed(1) + "°";

  function setDisabled(button, off) { button.setAttribute("aria-disabled", off); }

  function writeText() {
    sliders.forEach((s) => {
      const text = (+s.value).toFixed(+(s.dataset.digits || 0)) + s.dataset.unit;
      document.querySelector(`output[for=${s.id}]`).textContent = text;
      s.setAttribute("aria-valuetext", text);
    });
    const row = (name, est) => {
      const err = est && E.poseError(est, scene.truth);
      $(name + "-pos").textContent = err ? metres(err[0]) : "can't locate";
      $(name + "-head").textContent = err ? degrees(err[1]) : "n/a";
    };
    row("guess", scene.guess);
    row("solo", scene.solo && scene.solo.pose);
    row("ekf", scene.ekf.pose);

    const total = scene.readings.length, count = scene.count;
    let text;
    if (!total) text = "No landmarks in view, so there is nothing to correct the guess with. Move or turn the robot.";
    else if (state.step === null) text = `Using ${total > 1 ? `all ${total} readings` : "the only reading"}. Start from the guess to add them one at a time.`;
    else if (!count) text = `0 of ${total} readings used. The EKF estimate is just the starting guess.`;
    else {
      const [i, j, d, a] = scene.readings[count - 1];
      text = `Reading ${count} of ${total}: the ${sensors[i].name} sensor sees landmark ${j} at ${metres(d)}, ${degrees(a)}. ` +
        `EKF position error is now ${metres(E.poseError(scene.ekf.pose, scene.truth)[0])}.`;
    }
    if ($("step-text").textContent !== text) $("step-text").textContent = text;
    setDisabled($("step-start"), !total || state.step === 0);
    setDisabled($("step-back"), !total || count === 0);
    setDisabled($("step-next"), !total || (state.step !== null && count === total));
    setDisabled($("step-all"), !total || state.step === null);
  }

  // ---------- update ----------
  function update(options = {}) {
    cancelAnimationFrame(animation);
    calculate();
    if (!options.keepTrials) $("trials-out").replaceChildren();
    writeText();
    const from = shown, to = scene.ekf;
    if (!options.animate || !from || reducedMotion.matches) {
      shown = to;
      draw();
      return;
    }
    const turn = E.wrapAngle(to.pose[2] - from.pose[2]);
    let start = null;
    const frame = (now) => {
      if (start === null) start = now;
      const p = clamp((now - start) / 350, 0, 1), t = 1 - (1 - p) ** 3;
      const mix = (a, b) => a + (b - a) * t;
      shown = p === 1 ? to : {
        pose: [mix(from.pose[0], to.pose[0]), mix(from.pose[1], to.pose[1]), from.pose[2] + turn * t],
        P: from.P.map((r, i) => r.map((v, j) => mix(v, to.P[i][j]))),
      };
      draw();
      if (p < 1) animation = requestAnimationFrame(frame);
    };
    animation = requestAnimationFrame(frame);
  }

  function moveTo(x, y) {
    state.x = clamp(x, -HALF_W, HALF_W);
    state.y = clamp(y, -HALF_H, HALF_H);
    update();
  }
  function turnTo(theta) {
    $("heading").value = Math.round(E.deg(E.wrapAngle(theta)));
    update();
  }

  // ---------- pointer: click or tap moves, mouse drag turns ----------
  const toField = (event) => {
    const box = map.getBoundingClientRect();
    return [((event.clientX - box.left) / box.width - 0.5) * 2 * HALF_W,
      (0.5 - (event.clientY - box.top) / box.height) * 2 * HALF_H];
  };
  let press = null;
  map.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false };
    if (e.pointerType === "mouse") map.setPointerCapture(e.pointerId);
  });
  map.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.dragged = true;
    if (press.dragged && e.pointerType === "mouse") {
      const [x, y] = toField(e);
      if (Math.hypot(x - state.x, y - state.y) > 0.1) turnTo(Math.atan2(y - state.y, x - state.x));
    }
  });
  map.addEventListener("pointerup", (e) => {
    if (press && e.pointerId === press.id && !press.dragged) moveTo(...toField(e));
    press = null;
  });
  // fires when a touch turns into a page scroll
  map.addEventListener("pointercancel", () => { press = null; });

  map.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!step || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.shiftKey) {
      if (!step[0]) return;
      e.preventDefault();
      turnTo(E.rad(+$("heading").value - 5 * step[0]));
    } else {
      e.preventDefault();
      moveTo(state.x + 0.25 * step[0], state.y + 0.25 * step[1]);
    }
  });

  // ---------- controls ----------
  $("controls").addEventListener("submit", (e) => e.preventDefault());
  sliders.forEach((s) => s.addEventListener("input", () => update()));
  ["front", "rear"].forEach((id) => $(id).addEventListener("change", () => update()));

  const onStep = (id, next) => $(id).addEventListener("click", () => {
    if ($(id).getAttribute("aria-disabled") === "true") return;
    state.step = next();
    update({ animate: true, keepTrials: true });
  });
  onStep("step-start", () => 0);
  onStep("step-back", () => scene.count - 1);
  onStep("step-next", () => (state.step === null ? 1 : scene.count + 1));
  onStep("step-all", () => null);

  $("noise").addEventListener("click", () => { state.seed++; update(); });
  $("reset-all").addEventListener("click", () => {
    $("controls").reset();
    Object.assign(state, { x: E.TRUE_POSE[0], y: E.TRUE_POSE[1], seed: 0, step: null });
    update();
  });
  $("trials").addEventListener("click", () => {
    const { truth, guessError, enabled } = setup();
    const result = E.runTrials(truth, guessError, sensors, enabled, 200);
    const cell = (name, k) => {
      const r = result[name];
      if (!r.located) return "can't locate";
      return k === "missed" ? String(result.runs - r.located) : metres(r.position[k]);
    };
    const missed = ["ekf", "sensorsOnly"].some((n) => result[n].located && result[n].located < result.runs);
    const rows = [["Sensors only", "sensorsOnly"], ["EKF", "ekf"]].map(([label, n]) =>
      `<tr><th scope="row">${label}</th><td>${cell(n, "mean")}</td><td>${result[n].located ? cell(n, "worst") : "n/a"}</td>` +
      (missed ? `<td>${cell(n, "missed")}</td>` : "") + "</tr>").join("");
    $("trials-out").innerHTML = `<table><caption>Position error over ${result.runs} trials</caption>
      <thead><tr><th scope="col">Method</th><th scope="col">Mean</th><th scope="col">Worst</th>${missed ? '<th scope="col">Not located</th>' : ""}</tr></thead><tbody>
      <tr><th scope="row">Starting guess</th><td>${metres(E.poseError(scene.guess, truth)[0])}</td><td>${metres(E.poseError(scene.guess, truth)[0])}</td>${missed ? "<td>0</td>" : ""}</tr>${rows}</tbody></table>`;
  });

  new ResizeObserver(() => { if (scene) draw(); }).observe(map);
  if (document.fonts) document.fonts.ready.then(() => { if (scene) draw(); });
  update();
})();
