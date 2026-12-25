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
  const INK = color("truth"), MUTED = color("muted"), GRID = color("grid");
  const COLORS = { truth: INK, wheels: color("guess"), sensors: color("solo"), ekf: color("ekf") };
  const DASH = { wheels: [7, 4], sensors: [7, 4], ekf: [] };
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

  function drawView(canvas, centre, metresWide) {
    const { g, w, h } = prepare(canvas);
    if (!w) return;
    const k = w / metresWide;                         // pixels per metre
    const X = (x) => w / 2 + (x - centre[0]) * k;
    const Y = (y) => h / 2 - (y - centre[1]) * k;
    const close = metresWide < 10;
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(X(x1), Y(y1)); g.lineTo(X(x2), Y(y2)); g.stroke(); };

    const grid = close ? 1 : 2;
    g.lineWidth = 1;
    g.strokeStyle = GRID;
    for (let x = -14; x <= 14; x += grid) line(x, -12, x, 12);
    for (let y = -12; y <= 12; y += grid) line(-14, y, 14, y);

    // view cones, and lines to the landmarks each sensor saw
    const { truth, readings, estimates, trails } = sim;
    const enabled = enabledSensors();
    const body = E.makeTransform(...truth);
    const spots = sensors.map((s) => E.transformPoint(body, [s.x, s.y]));
    sensors.forEach((s, i) => {
      if (!enabled[i]) return;
      const facing = -(truth[2] + s.theta), [sx, sy] = spots[i];
      g.fillStyle = "rgba(255,255,255,.055)";
      g.beginPath();
      g.moveTo(X(sx), Y(sy));
      g.arc(X(sx), Y(sy), s.maxRange * k, facing - s.fov / 2, facing + s.fov / 2);
      g.fill();
    });
    g.strokeStyle = "rgba(255,255,255,.5)";
    readings.forEach(([i, j]) => { if (enabled[i]) line(...spots[i], ...E.LANDMARKS[j]); });

    // outline of what the sensor being added would see
    if (adding) {
      const s = newSensor(), facing = -(truth[2] + s.theta);
      const [sx, sy] = E.transformPoint(body, [s.x, s.y]);
      g.fillStyle = g.strokeStyle = COLORS.ekf;
      g.lineWidth = 1.5; g.setLineDash([6, 4]);
      g.beginPath();
      g.moveTo(X(sx), Y(sy));
      g.arc(X(sx), Y(sy), s.maxRange * k, facing - s.fov / 2, facing + s.fov / 2);
      g.closePath();
      g.globalAlpha = 0.12; g.fill();
      g.globalAlpha = 1; g.stroke();
      g.setLineDash([]);
      g.fillRect(X(sx) - 3, Y(sy) - 3, 6, 6);
    }

    // landmarks
    const size = clamp(0.24 * k, 5, 14);
    g.font = "600 " + Math.round(clamp(0.42 * k, 11, 16)) + "px \"Hanken Grotesk\", sans-serif";
    g.fillStyle = MUTED;
    E.LANDMARKS.forEach(([lx, ly], j) => {
      const x = X(lx), y = Y(ly);
      g.beginPath(); g.moveTo(x, y - size); g.lineTo(x + size, y + size * 0.8); g.lineTo(x - size, y + size * 0.8); g.fill();
      const right = x + size + 16 > w;
      g.textAlign = right ? "right" : "left";
      g.fillText(j, right ? x - size - 3 : x + size + 3, y + 5);
    });

    // paths. Sensors only is separate fixes, not a path, so it gets dots.
    g.globalAlpha = 0.65;
    g.lineWidth = close ? 2 : 1.5;
    for (const name of ["truth", "wheels", "ekf"]) {
      g.strokeStyle = COLORS[name];
      g.setLineDash(name === "wheels" ? [5, 4] : []);
      g.beginPath();
      trails[name].forEach(([x, y], n) => (n ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.stroke();
    }
    g.setLineDash([]);
    g.fillStyle = COLORS.sensors;
    const dot = close ? 4 : 2.5;
    trails.sensors.forEach(([x, y]) => g.fillRect(X(x) - dot / 2, Y(y) - dot / 2, dot, dot));
    g.globalAlpha = 1;

    // the real robot, seen from above
    const thick = close ? 3 : 2;
    g.save();
    g.translate(X(truth[0]), Y(truth[1]));
    g.rotate(-truth[2]);
    g.scale(k, k);
    g.fillStyle = INK;
    [[-0.27, -0.3], [0.05, -0.3], [-0.27, 0.22], [0.05, 0.22]].forEach(([a, b]) => g.fillRect(a, b, 0.22, 0.08));
    g.fillStyle = "rgba(16,20,27,.7)"; g.strokeStyle = INK; g.lineWidth = thick / k;
    g.beginPath(); g.rect(-0.3, -0.22, 0.6, 0.44); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0.6, 0); g.stroke();
    g.restore();

    // each estimate: 95% ellipse, a dot, and a line for its heading
    for (const name of ["wheels", "sensors", "ekf"]) {
      const [pose, P] = estimates[name];
      if (!E.pinnedDown(P)) continue;
      const e = E.ellipse95(P), [x, y, t] = pose;
      g.fillStyle = g.strokeStyle = COLORS[name];
      g.lineWidth = thick - 0.5; g.setLineDash([2, 4]);
      g.beginPath(); g.ellipse(X(x), Y(y), e.major * k, e.minor * k, -e.angle, 0, 2 * Math.PI);
      g.globalAlpha = 0.12; g.fill();
      g.globalAlpha = 1; g.stroke();
      g.lineWidth = thick; g.setLineDash(DASH[name]);
      g.beginPath(); g.arc(X(x), Y(y), close ? 6 : 3.5, 0, 2 * Math.PI); g.fill();
      line(x, y, x + 0.6 * Math.cos(t), y + 0.6 * Math.sin(t));
    }
    g.setLineDash([]);
  }

  function draw() {
    drawView(map, [0, 0], 2 * HALF_W);
    drawView(zoom, sim.truth, 4.6);
  }

  // ---------- text ----------
  function writeSliders() {
    sliders.forEach((s) => {
      const text = Number(s.value).toFixed(Number(s.dataset.digits || 0)) + (s.dataset.unit || "");
      document.querySelector(`output[for=${s.id}]`).textContent = text;
      s.setAttribute("aria-valuetext", text);
    });
  }

  function writeTable() {
    for (const name in sim.estimates) {
      const [pose, P] = sim.estimates[name], located = E.pinnedDown(P);
      const [position, heading] = E.poseError(pose, sim.truth);
      $(name + "-pos").textContent = located ? position.toFixed(2) + " m" : "can't locate";
      $(name + "-head").textContent = located ? E.deg(heading).toFixed(1) + "°" : "n/a";
    }
    const seen = sim.readings.length;
    $("drive-text").textContent = `Drove ${sim.distance.toFixed(1)} m. ${seen} landmark reading${seen === 1 ? "" : "s"}.`;

    // why the sensors alone can't locate the robot right now
    let problem = "";
    if (!E.pinnedDown(sim.estimates.sensors[1])) {
      const landmarks = new Set(sim.readings.map((r) => r[1])).size;
      problem = "Sensors only can't locate the robot. " + (landmarks === 0 ? "They see no landmarks."
        : landmarks === 1 ? "They see only one landmark, so the heading is unknown." : "The readings are too noisy.");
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
  // named after the way it points, e.g. "Left sensor" or "45° right sensor"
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
    label.append(box, ` ${sensor.name[0].toUpperCase()}${sensor.name.slice(1)} sensor`);
    $("imu").closest("label").before(label);
    sensors.push(sensor);
    boxes.push(box);
  }

  function removeAddedSensors() {
    sensors.length = boxes.length = 2;
    document.querySelectorAll(".check.added").forEach((el) => el.remove());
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
    start.x = ((e.clientX - box.left) / box.width - 0.5) * 2 * HALF_W;
    start.y = (0.5 - (e.clientY - box.top) / box.height) * 2 * HALF_H;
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
  $("reset-all").addEventListener("click", () => {
    $("controls").reset();
    start.x = E.TRUE_POSE[0]; start.y = E.TRUE_POSE[1];
    removeAddedSensors();
    writeSliders();
    restart();
    showForm(false);
  });

  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (!inView) letGo(); else if (performance.now() < awakeUntil) wake();
  }).observe($("bench"));
  new ResizeObserver(() => { if (sim) draw(); }).observe(map);
  if (document.fonts) document.fonts.ready.then(() => { if (sim) draw(); });
  writeSliders();
  restart();
})();
