/* sim.js: drawing, driving and controls for the simulator. The maths is in ekf.js. */
(function () {
  "use strict";
  const E = window.EKF;
  const $ = (id) => document.getElementById(id);
  const map = $("map"), zoom = $("zoom");
  const sliders = ["gx", "gy", "gh", "nd", "na", "ni", "nw", "sx", "sy", "sd", "sw", "sr"].map($);
  const MAX_SENSORS = 6;
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue("--" + name).trim();
  const INK = color("truth"), MUTED = color("muted"), GRID = color("grid"), CARD = color("card");
  const COLORS = { truth: INK, wheels: color("guess"), sensors: color("solo"), ekf: color("ekf") };
  // the Python window's line styles: lengths are multiples of the line width
  const DASHED = [3.7, 1.6], DOTTED = [1, 1.65], SOLID = [];
  const STYLE = { wheels: DASHED, sensors: DASHED, ekf: SOLID };
  const WIDTH = { wheels: 2, sensors: 3, ekf: 2 };
  const AXIS = { left: 26, right: 8, top: 6, bottom: 22 };      // room for the numbers around the map
  const HALF_W = 10, HALF_H = 7;
  const DRIVE_SPEED = 2, TURN_SPEED = E.rad(100);     // m/s, rad/s
  const REST_AFTER = 3000;                            // ms the sensors keep reading once parked
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const sensors = E.defaultSensors();                 // "Add sensor" puts more on the end
  const boxes = [$("front"), $("rear")];              // one tick box per sensor, in the same order
  let adding = false;                                 // is the "add sensor" form open?
  const start = { x: E.TRUE_POSE[0], y: E.TRUE_POSE[1] };
  const held = new Set();                             // directions being pressed
  let sim = null, frame = 0, last = 0, awakeUntil = 0, tableAt = 0, inView = true;

  // ---------- simulate ----------
  const value = (id) => Number($(id).value);

  function useNoiseSliders() {
    // both the simulation and the EKF read these
    sensors.forEach((s) => {
      if (s.rangeNoise !== null) s.rangeNoise = value("nd");
      if (s.bearingNoise !== null) s.bearingNoise = E.rad(value("na"));
    });
  }
  const enabledSensors = () => boxes.map((box) => box.checked);

  function restart() {
    const truth = [clamp(start.x, -E.MAP_LIMIT[0], E.MAP_LIMIT[0]),
      clamp(start.y, -E.MAP_LIMIT[1], E.MAP_LIMIT[1]), E.TRUE_POSE[2]];
    const guess = [truth[0] + value("gx"), truth[1] + value("gy"), E.wrapAngle(truth[2] + E.rad(value("gh")))];
    sim = new E.DriveSim(truth, guess, E.START_UNCERTAINTY, sensors, E.makeNormal(Math.floor(Math.random() * 1e9)));
    step(0);                                          // take the first set of readings
    draw();
    writeTable();
    wake();
  }

  function step(dt) {
    const forward = held.has("forward") - held.has("back");
    const turn = held.has("left") - held.has("right");
    useNoiseSliders();
    sim.step(forward * DRIVE_SPEED, turn * TURN_SPEED, dt, value("nw"),
      enabledSensors(), $("imu").checked ? E.rad(value("ni")) : null);
  }

  // runs while the robot is driven and for a moment after, then rests
  function tick(now) {
    frame = 0;
    step(Math.min((now - last) / 1000, 0.1));         // no big jumps after a pause
    last = now;
    draw();
    if (now - tableAt > 200) { writeTable(); tableAt = now; }
    if (held.size) awakeUntil = now + REST_AFTER;
    if (inView && now < awakeUntil) frame = requestAnimationFrame(tick);
    else writeTable();
  }
  function wake() {
    awakeUntil = performance.now() + (reducedMotion.matches ? 300 : REST_AFTER);
    if (!frame && inView) { last = performance.now(); frame = requestAnimationFrame(tick); }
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

  // the map's canvas is as tall as the map needs, plus its numbers
  function sizeMap() {
    const w = map.clientWidth - AXIS.left - AXIS.right;
    map.style.height = Math.round((w * HALF_H) / HALF_W + AXIS.top + AXIS.bottom) + "px";
  }

  // draw everything into the rectangle [left, top, wide, high], showing metres x0..x1
  function drawView(g, left, top, wide, high, x0, x1, middleY, step) {
    const k = wide / (x1 - x0);                       // pixels per metre
    const pt = clamp(wide / 540, 0.8, 1.3);           // one matplotlib point, in pixels
    const X = (x) => left + (x - x0) * k;
    const Y = (y) => top + high / 2 - (y - middleY) * k;
    const { truth, readings, estimates, trails } = sim;
    const pen = (stroke, width, style = SOLID) => {
      g.strokeStyle = stroke;
      g.lineWidth = width * pt;
      g.setLineDash(style.map((n) => n * width * pt));
    };
    const line = (xa, ya, xb, yb) => { g.beginPath(); g.moveTo(X(xa), Y(ya)); g.lineTo(X(xb), Y(yb)); g.stroke(); };
    const square = (x, y, size) => g.fillRect(X(x) - (size * pt) / 2, Y(y) - (size * pt) / 2, size * pt, size * pt);

    g.save();
    g.beginPath(); g.rect(left, top, wide, high); g.clip();
    g.fillStyle = CARD; g.fillRect(left, top, wide, high);
    const half = high / 2 / k;
    pen(GRID, 0.8);
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) line(x, middleY - half, x, middleY + half);
    for (let y = Math.ceil((middleY - half) / step) * step; y <= middleY + half; y += step) line(x0, y, x1, y);

    // each enabled sensor's view cone
    const enabled = enabledSensors();
    const body = E.makeTransform(...truth);
    const wedge = (s) => {
      const facing = -(truth[2] + s.theta), [sx, sy] = E.transformPoint(body, [s.x, s.y]);
      g.beginPath();
      if (s.fov < 2 * Math.PI) g.moveTo(X(sx), Y(sy));
      g.arc(X(sx), Y(sy), s.maxRange * k, facing - s.fov / 2, facing + s.fov / 2);
      g.closePath();
      return [sx, sy];
    };
    g.fillStyle = "rgba(255,255,255,.07)";
    const spots = sensors.map((s, i) => { const spot = wedge(s); if (enabled[i]) g.fill(); return spot; });

    // 95% regions
    const located = ["wheels", "sensors", "ekf"].filter((name) => E.pinnedDown(estimates[name][1]));
    for (const name of located) {
      const [pose, P] = estimates[name], e = E.ellipse95(P);
      g.beginPath();
      g.ellipse(X(pose[0]), Y(pose[1]), e.major * k, e.minor * k, -e.angle, 0, 2 * Math.PI);
      g.fillStyle = COLORS[name];
      g.globalAlpha = 0.12; g.fill(); g.globalAlpha = 1;
      pen(COLORS[name], 1.5, DOTTED); g.stroke();
    }

    // what the sensor being added would see
    let newSpot = null;
    if (adding) {
      newSpot = wedge(newSensor());
      g.fillStyle = COLORS.ekf;
      g.globalAlpha = 0.14; g.fill(); g.globalAlpha = 1;
      pen(COLORS.ekf, 1.5, DASHED); g.stroke();
    }

    // lines to the landmarks each sensor saw, then the landmarks
    pen("rgba(255,255,255,.55)", 1, DOTTED);
    readings.forEach(([i, j]) => { if (enabled[i]) line(...spots[i], ...E.LANDMARKS[j]); });
    g.fillStyle = MUTED;
    g.font = `400 ${Math.round(clamp(8.5 * pt, 10, 12))}px "Hanken Grotesk", sans-serif`;
    g.textAlign = "left";
    const size = 4.6 * pt;
    E.LANDMARKS.forEach(([lx, ly], j) => {
      const x = X(lx), y = Y(ly);
      g.beginPath(); g.moveTo(x, y - size); g.lineTo(x + size, y + size); g.lineTo(x - size, y + size); g.fill();
      g.fillText(j, x + 7 * pt, y - 4 * pt);
    });

    // paths. Sensors only is separate fixes, not a path, so it gets dots.
    g.globalAlpha = 0.7;
    for (const name of ["truth", "wheels", "ekf"]) {
      pen(COLORS[name], 1.3, STYLE[name] || SOLID);
      g.beginPath();
      trails[name].forEach(([x, y], n) => (n ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.stroke();
    }
    g.fillStyle = COLORS.sensors;
    trails.sensors.forEach(([x, y]) => { g.beginPath(); g.arc(X(x), Y(y), 1.5 * pt, 0, 2 * Math.PI); g.fill(); });
    g.globalAlpha = 1;
    g.fillStyle = MUTED;
    spots.forEach((spot, i) => { if (enabled[i]) square(...spot, 5); });

    // circle = body, line = which way it faces. The real robot is filled in.
    const robot = ([x, y, t], ink, width, style) => {
      g.beginPath(); g.arc(X(x), Y(y), 0.3 * k, 0, 2 * Math.PI);
      if (!style) { g.globalAlpha = 0.85; g.fillStyle = ink; g.fill(); }
      pen(ink, width, style || SOLID); g.stroke();
      g.globalAlpha = 1;
      pen(ink, width);
      line(x, y, x + 0.6 * Math.cos(t), y + 0.6 * Math.sin(t));
    };
    robot(truth, INK, 2);
    for (const name of located) robot(estimates[name][0], COLORS[name], WIDTH[name], STYLE[name]);
    if (newSpot) { g.fillStyle = COLORS.ekf; square(...newSpot, 6); }
    g.restore();
    g.setLineDash([]);
    g.strokeStyle = color("line"); g.lineWidth = 1;
    g.strokeRect(left + 0.5, top + 0.5, wide - 1, high - 1);
  }

  function draw() {
    sizeMap();
    let { g, w, h } = prepare(map);
    if (!w) return;
    const wide = w - AXIS.left - AXIS.right, high = h - AXIS.top - AXIS.bottom;
    drawView(g, AXIS.left, AXIS.top, wide, high, -HALF_W, HALF_W, 0, 2);
    g.fillStyle = MUTED;
    g.font = "400 11px \"Hanken Grotesk\", sans-serif";
    const number = (n) => String(n).replace("-", "\u2212");
    g.textAlign = "center";
    for (let x = -10; x <= 10; x += 2) g.fillText(number(x), AXIS.left + ((x + HALF_W) / (2 * HALF_W)) * wide, h - 7);
    g.textAlign = "right";
    for (let y = -6; y <= 6; y += 2) g.fillText(number(y), AXIS.left - 6, AXIS.top + (0.5 - y / (2 * HALF_H)) * high + 4);

    ({ g, w, h } = prepare(zoom));
    drawView(g, 0, 0, w, h, sim.truth[0] - 2.8, sim.truth[0] + 2.8, sim.truth[1], 1);
  }

  // ---------- text ----------
  function writeSliders() {
    sliders.forEach((s) => {
      const text = Number(s.value).toFixed(Number(s.dataset.digits || 0)) + (s.dataset.unit || "");
      document.querySelector(`output[for=${s.id}]`).textContent = text;
      s.setAttribute("aria-valuetext", text);
      // the handle is 17px wide, so its middle isn't quite at the percentage
      const part = (s.value - s.min) / (s.max - s.min);
      s.style.setProperty("--fill", `calc(${part * 100}% + ${(0.5 - part) * 17}px)`);
    });
  }

  function writeTable() {
    for (const name in sim.estimates) {
      const [pose, P] = sim.estimates[name], located = E.pinnedDown(P);
      const [position, heading] = E.poseError(pose, sim.truth);
      const pos = $(name + "-pos"), std = (n) => Math.sqrt(Math.max(P[n][n], 0)).toFixed(2);
      pos.colSpan = located ? 1 : 2;
      $(name + "-head").hidden = !located;
      pos.textContent = located ? position.toFixed(2) + " m" : "can't locate";
      $(name + "-head").textContent = located ? E.deg(heading).toFixed(1) + "°" : "";
      $(name + "-std").textContent = located ? `${std(0)} / ${std(1)} m` : "";
    }
    const seen = sim.readings.length;
    $("drive-text").textContent = `Drove ${sim.distance.toFixed(1)} m.  ${seen} landmark reading${seen === 1 ? "" : "s"}.`;

    // why the sensors alone can't locate the robot right now
    let problem = "";
    if (!E.pinnedDown(sim.estimates.sensors[1])) {
      const landmarks = new Set(sim.readings.map((r) => r[1])).size;
      problem = "Sensors only can't localize the robot.\n" + (landmarks === 0 ? "They see no landmarks."
        : landmarks === 1 ? "They only see one landmark, so the robot's heading is unknown." : "The readings are too noisy.");
    }
    if ($("problem").textContent !== problem) $("problem").textContent = problem;
  }

  // ---------- driving ----------
  const KEYS = { w: "forward", arrowup: "forward", s: "back", arrowdown: "back",
    a: "left", arrowleft: "left", d: "right", arrowright: "right" };
  const press = (direction) => { held.add(direction); wake(); };

  addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase(), direction = KEYS[key];
    if (!direction || e.ctrlKey || e.altKey || e.metaKey) return;
    const onMap = document.activeElement === map;
    // the arrows scroll the page and move the sliders, so they only drive from the map
    if (key.startsWith("arrow") ? !onMap : !inView) return;
    e.preventDefault();
    press(direction);
  });
  addEventListener("keyup", (e) => { held.delete(KEYS[e.key.toLowerCase()]); });
  const letGo = () => held.clear();
  addEventListener("blur", letGo);                    // switching windows hides the key release
  document.addEventListener("visibilitychange", letGo);
  map.addEventListener("blur", letGo);

  document.querySelectorAll("#pad button").forEach((button) => {
    const direction = button.dataset.drive;
    button.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press(direction);
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((type) =>
      button.addEventListener(type, () => held.delete(direction)));
    button.addEventListener("contextmenu", (e) => e.preventDefault());
    // keyboards and screen readers send a click with no press: drive a short way
    button.addEventListener("click", (e) => {
      if (e.detail) return;
      press(direction);
      setTimeout(() => held.delete(direction), 300);
    });
  });

  // ---------- adding a sensor ----------
  // named after the way it points, e.g. "left" or "45° right"
  function sensorName(degrees) {
    const names = { 0: "front", 90: "left", "-90": "right", 180: "rear", "-180": "rear" };
    const name = names[degrees] || `${Math.abs(degrees)}° ${degrees > 0 ? "left" : "right"}`;
    const taken = new Set(sensors.map((s) => s.name));
    if (!taken.has(name)) return name;
    let n = 2;
    while (taken.has(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  }

  // the sensor described by the form
  function newSensor() {
    const kind = document.querySelector("input[name=kind]:checked").value;
    return { name: sensorName(value("sd")), x: value("sx"), y: value("sy"), theta: E.rad(value("sd")),
      rangeNoise: kind === "angle" ? null : value("nd"),
      bearingNoise: kind === "distance" ? null : E.rad(value("na")),
      maxRange: value("sr"), fov: E.rad(value("sw")) };
  }

  // the form takes the place of the other controls while it's open
  function showForm(open) {
    adding = open;
    document.querySelectorAll(".sensor-form").forEach((el) => { el.hidden = !open; });
    document.querySelectorAll(".main-controls").forEach((el) => { el.hidden = open; });
    const full = sensors.length >= MAX_SENSORS;
    $("add-sensor").setAttribute("aria-disabled", full);
    $("add-sensor").textContent = full ? "No room for more" : "Add sensor";
    draw();
  }

  function addSensor() {
    const sensor = newSensor();
    const label = document.createElement("label"), box = document.createElement("input");
    label.className = "check added";
    box.type = "checkbox";
    box.checked = true;
    box.addEventListener("change", wake);
    label.append(box, " " + sensor.name);
    $("imu").closest("label").before(label);
    sensors.push(sensor);
    boxes.push(box);
  }

  $("add-sensor").addEventListener("click", () => {
    if (sensors.length >= MAX_SENSORS) return;
    showForm(true);
    $("sx").focus({ preventScroll: true });
  });
  $("sensor-add").addEventListener("click", () => { addSensor(); showForm(false); $("add-sensor").focus({ preventScroll: true }); wake(); });
  $("sensor-cancel").addEventListener("click", () => { showForm(false); $("add-sensor").focus({ preventScroll: true }); });

  // ---------- controls ----------
  // a click, or a tap that didn't turn into a scroll, starts the drive somewhere else
  map.addEventListener("click", (e) => {
    const box = map.getBoundingClientRect();
    const x = (e.clientX - box.left - AXIS.left) / (box.width - AXIS.left - AXIS.right);
    const y = (e.clientY - box.top - AXIS.top) / (box.height - AXIS.top - AXIS.bottom);
    if (x < 0 || x > 1 || y < 0 || y > 1) return;     // on the numbers, not the map
    start.x = (x - 0.5) * 2 * HALF_W;
    start.y = (0.5 - y) * 2 * HALF_H;
    restart();
  });
  $("controls").addEventListener("submit", (e) => e.preventDefault());
  sliders.forEach((s) => s.addEventListener("input", () => {
    writeSliders();
    // the guess only matters at the start of a drive
    if (["gx", "gy", "gh"].includes(s.id)) restart();
    else if (adding) draw();
    else wake();
  }));
  ["front", "rear", "imu"].forEach((id) => $(id).addEventListener("change", wake));
  $("restart").addEventListener("click", restart);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (!inView) letGo(); else if (performance.now() < awakeUntil) wake();
  }).observe($("bench"));
  new ResizeObserver(() => { if (sim) draw(); }).observe($("bench"));
  if (document.fonts) document.fonts.ready.then(() => { if (sim) draw(); });
  writeSliders();
  restart();
})();
