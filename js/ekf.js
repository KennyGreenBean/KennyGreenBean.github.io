/*
  ekf.js: simulator maths only. No drawing, no page access.
  JavaScript port of frames.py, sensors.py, simulate.py, ekf.py, sensors_only.py
  and drive.py from https://github.com/KennyGreenBean/2d-robot-sim

  pose    = [x, y, theta]
  P       = 3x3 covariance, as an array of rows
  reading = [sensor index, landmark index, distance, angle]
            distance or angle is null if the sensor doesn't measure it
  normal  = function that returns one standard normal random sample
*/
(function (root) {
  "use strict";

  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  // ---------- small matrix helpers (arrays of rows) ----------
  const transpose = (A) => A[0].map((_, j) => A.map((row) => row[j]));
  const matmul = (A, B) =>
    A.map((row) => B[0].map((_, j) => row.reduce((sum, v, k) => sum + v * B[k][j], 0)));

  // the innovation covariance is 1x1 (one measured number) or 2x2 (both)
  function invertSmall(A) {
    if (A.length === 1) return [[1 / A[0][0]]];
    const [[a, b], [c, d]] = A;
    const det = a * d - b * c;
    return [[d / det, -b / det], [-c / det, a / det]];
  }

  // ---------- frames.py ----------
  function makeTransform(x, y, theta) {
    const c = Math.cos(theta), s = Math.sin(theta);
    return [[c, -s, x], [s, c, y], [0, 0, 1]];
  }

  function transformPoint(T, p) {
    return [
      T[0][0] * p[0] + T[0][1] * p[1] + T[0][2],
      T[1][0] * p[0] + T[1][1] * p[1] + T[1][2],
    ];
  }

  function inverse(T) {
    const [[a, b, tx], [c, d, ty]] = T;
    return [[a, c, -(a * tx + c * ty)], [b, d, -(b * tx + d * ty)], [0, 0, 1]];
  }

  // keep an angle in [-pi, pi). JS % keeps the sign, Python's doesn't.
  function wrapAngle(theta) {
    const turn = 2 * Math.PI;
    return ((((theta + Math.PI) % turn) + turn) % turn) - Math.PI;
  }

  // ---------- sensors.py ----------
  function defaultSensors() {
    return [
      { name: "front", x: 0.4, y: 0.15, theta: 0,
        rangeNoise: 0.2, bearingNoise: rad(3), maxRange: 6, fov: rad(90) },
      { name: "rear", x: -0.3, y: 0, theta: rad(180),
        rangeNoise: 0.2, bearingNoise: rad(3), maxRange: 6, fov: rad(90) },
    ];
  }

  // the IMU's compass measures the robot's heading directly: std dev of its error (rad)
  const IMU_NOISE = rad(5);

  // ---------- simulate.py ----------
  const LANDMARKS = [
    [-9, 0], [-5, 5], [-5, -5], [-2, 1], [0, 5.5],
    [0, -5.5], [2, -1], [5, 5], [5, -5], [9, 0],
  ];
  const TRUE_POSE = [0, 3, rad(40)];

  // drive forward by distance (m) while turning by turn (rad)
  function move([x, y, theta], distance, turn) {
    const middle = theta + turn / 2;
    return [x + distance * Math.cos(middle), y + distance * Math.sin(middle), wrapAngle(theta + turn)];
  }

  // std dev of the error in the wheels' (distance, turn) report. Variance grows with
  // the motion, so the drift doesn't depend on the step size.
  const wheelNoiseStd = (distance, turn, wheelNoise) =>
    wheelNoise * Math.sqrt(Math.abs(distance) + Math.abs(turn));

  function expectedReading(pose, landmark, sensor) {
    const T = matmul(makeTransform(...pose), makeTransform(sensor.x, sensor.y, sensor.theta));
    const p = transformPoint(inverse(T), landmark);
    return [Math.hypot(p[0], p[1]), Math.atan2(p[1], p[0])];
  }

  // leave normal out for perfect readings
  function takeReadings(pose, sensors, normal) {
    const readings = [];
    sensors.forEach((sensor, i) => {
      LANDMARKS.forEach((landmark, j) => {
        let [d, angle] = expectedReading(pose, landmark, sensor);
        if (d > sensor.maxRange || Math.abs(angle) > sensor.fov / 2) return;
        if (normal) {
          if (sensor.rangeNoise !== null) d += normal() * sensor.rangeNoise;
          if (sensor.bearingNoise !== null) angle = wrapAngle(angle + normal() * sensor.bearingNoise);
        }
        readings.push([i, j, sensor.rangeNoise === null ? null : d,
          sensor.bearingNoise === null ? null : angle]);
      });
    });
    return readings;
  }

  // the IMU's noisy reading of the robot's heading on the map
  const takeHeading = (pose, imuNoise, normal) => wrapAngle(pose[2] + imuNoise * normal());

  // ---------- ekf.py ----------
  function measurementJacobian(pose, landmark, sensor) {
    const [x, y, theta] = pose;
    const c = Math.cos(theta), s = Math.sin(theta);
    const mx = sensor.x, my = sensor.y;
    const dsx = -s * mx - c * my, dsy = c * mx - s * my;
    const dx = landmark[0] - (x + c * mx - s * my);
    const dy = landmark[1] - (y + s * mx + c * my);
    const q = dx * dx + dy * dy, d = Math.sqrt(q);
    return [
      [-dx / d, -dy / d, -(dx * dsx + dy * dsy) / d],
      [dy / q, -dx / q, (dy * dsx - dx * dsy) / q - 1],
    ];
  }

  // gain = how much of the difference (actual - expected reading) to believe. Normally it
  // depends on how unsure the guess is right now. trust = a fixed uncertainty to use
  // instead, which keeps the weights constant. H = slopes, std = each number's noise.
  // Returns the gain and how unsure the guess is after using it.
  function weigh(P, H, std, trust) {
    const Ht = transpose(H);
    const WHt = matmul(trust || P, Ht);
    const S = matmul(H, WHt).map((row, r) => row.map((v, k) => (r === k ? v + std[r] ** 2 : v)));
    const K = matmul(WHt, invertSmall(S));
    // this form is right for any gain, not just the best one
    const keep = matmul(K, H).map((row, r) => row.map((v, k) => (r === k ? 1 : 0) - v));
    const kept = matmul(matmul(keep, P), transpose(keep));
    const added = matmul(K.map((row) => row.map((v, k) => v * std[k] ** 2)), transpose(K));
    return [K, kept.map((row, r) => row.map((v, k) => v + added[r][k]))];
  }

  function correctOne(guess, P, reading, sensors, trust) {
    const [i, j, distance, angle] = reading;
    const sensor = sensors[i], landmark = LANDMARKS[j];
    const [expectedDistance, expectedAngle] = expectedReading(guess, landmark, sensor);
    const full = measurementJacobian(guess, landmark, sensor);

    const difference = [], H = [], std = [];
    if (distance !== null) {
      difference.push([distance - expectedDistance]);
      H.push(full[0]);
      std.push(sensor.rangeNoise);
    }
    if (angle !== null) {
      difference.push([wrapAngle(angle - expectedAngle)]);
      H.push(full[1]);
      std.push(sensor.bearingNoise);
    }
    if (!H.length) return [guess, P];

    const [K, U] = weigh(P, H, std, trust);
    const move = matmul(K, difference);
    return [[guess[0] + move[0][0], guess[1] + move[1][0], wrapAngle(guess[2] + move[2][0])], U];
  }

  function correct(guess, P, readings, sensors, trust = null) {
    return readings.reduce(([g, U], r) => correctOne(g, U, r, sensors, trust), [guess, P]);
  }

  // move the guess by what the wheels reported, and become less sure of it
  function predict(guess, P, distance, turn, wheelNoise) {
    const middle = guess[2] + turn / 2;
    const c = Math.cos(middle), s = Math.sin(middle);
    const F = [[1, 0, -distance * s], [0, 1, distance * c], [0, 0, 1]];
    const G = [[c, (-distance * s) / 2], [s, (distance * c) / 2], [0, 1]];
    const variance = wheelNoiseStd(distance, turn, wheelNoise) ** 2;
    const moved = matmul(matmul(F, P), transpose(F));
    const noise = matmul(matmul(G, [[variance, 0], [0, variance]]), transpose(G));
    const U = moved.map((row, r) => row.map((v, k) => v + noise[r][k]));
    return [move(guess, distance, turn), U.map((row, r) => row.map((v, k) => (v + U[k][r]) / 2))];
  }

  // update the guess with one IMU heading reading
  function correctHeading(guess, P, heading, imuNoise, trust = null) {
    const [K, U] = weigh(P, [[0, 0, 1]], [imuNoise], trust);
    const off = wrapAngle(heading - guess[2]);
    return [[guess[0] + K[0][0] * off, guess[1] + K[1][0] * off, wrapAngle(guess[2] + K[2][0] * off)], U];
  }

  // ---------- sensors_only.py ----------
  const diag = (a, b, c) => [[a, 0, 0], [0, b, 0], [0, 0, c]];
  const CANT_LOCATE = diag(1e6, 1e6, 1e6);

  function poseFromReadings(readings, sensors, heading = null) {
    const n = readings.length;
    const seen = readings.map(([i, , d, a]) =>
      transformPoint(makeTransform(sensors[i].x, sensors[i].y, sensors[i].theta),
        [d * Math.cos(a), d * Math.sin(a)]));
    const onMap = readings.map((r) => LANDMARKS[r[1]]);
    const mean = (pts) => [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / n);
    const ms = mean(seen), mm = mean(onMap);
    let theta = heading;
    if (theta === null) {
      // the turn that lines up the landmark layout the robot sees with the map
      let cross = 0, dot = 0;
      for (let k = 0; k < n; k++) {
        const sx = seen[k][0] - ms[0], sy = seen[k][1] - ms[1];
        const wx = onMap[k][0] - mm[0], wy = onMap[k][1] - mm[1];
        cross += sx * wy - sy * wx;
        dot += sx * wx + sy * wy;
      }
      theta = Math.atan2(cross, dot);
    }
    const c = Math.cos(theta), s = Math.sin(theta);
    return [mm[0] - (c * ms[0] - s * ms[1]), mm[1] - (s * ms[0] + c * ms[1]), theta];
  }

  // uncertainty: nudge each measured number a little, see how far the pose moves,
  // then scale by that sensor's noise
  function poseAndUncertainty(readings, sensors, heading = null, imuNoise = null, step = 1e-6) {
    const pose = poseFromReadings(readings, sensors, heading);
    const P = diag(0, 0, 0);
    const addSlope = (nudged, std) => {
      const change = nudged.map((v, m) => v - pose[m]);
      change[2] = wrapAngle(change[2]);
      const slope = change.map((v) => v / step);
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 3; c++) P[r][c] += slope[r] * slope[c] * std * std;
    };
    readings.forEach((reading, k) => {
      const sensor = sensors[reading[0]];
      [[2, sensor.rangeNoise], [3, sensor.bearingNoise]].forEach(([which, std]) => {
        const nudged = readings.map((r) => r.slice());
        nudged[k][which] += step;
        addSlope(poseFromReadings(nudged, sensors, heading), std);
      });
    });
    if (heading !== null) addSlope(poseFromReadings(readings, sensors, heading + step), imuNoise);
    return [pose, P];
  }

  // pose straight from the readings: no starting guess, no memory. Needs distance and
  // angle, and 2 different landmarks (or 1 landmark and the IMU).
  function locateWithoutGuess(allReadings, sensors, heading = null, imuNoise = null) {
    const readings = allReadings.filter((r) => r[2] !== null && r[3] !== null);
    if (new Set(readings.map((r) => r[1])).size >= 2) {
      const [pose, P] = poseAndUncertainty(readings, sensors);
      if (heading === null) return [pose, P];
      if (pinnedDown(P)) return correctHeading(pose, P, heading, imuNoise);
    }
    if (readings.length && heading !== null) return poseAndUncertainty(readings, sensors, heading, imuNoise);
    return [[0, 0, 0], CANT_LOCATE];
  }

  // did the readings actually locate the robot? (std dev under 5 m and 45 deg)
  function pinnedDown(P) {
    return Math.sqrt(P[0][0]) < 5 && Math.sqrt(P[1][1]) < 5 && Math.sqrt(P[2][2]) < rad(45);
  }

  // ---------- drive.py ----------
  const START_UNCERTAINTY = diag(0.5 ** 2, 0.5 ** 2, rad(10) ** 2);
  const SENSE_EVERY = 0.2;       // seconds between sets of landmark readings
  const MIN_RANGE = 0.5;         // ignore closer landmarks (m)
  // how sure the EKF acts about its guess when weighing a reading (std dev 0.08 m, 0.08 m,
  // 3 deg). Fixed, so the weights stay constant. null would let them adapt, like a normal EKF.
  const CONSTANT_TRUST = diag(0.08 ** 2, 0.08 ** 2, rad(3) ** 2);
  const TRAIL_STEP = 0.1;        // distance between saved trail points (m)
  const TRAIL_POINTS = 500;      // points kept per trail (about 50 m)
  const MAP_LIMIT = [9.6, 6.6];  // the robot can't drive past this x, y (m)

  class DriveSim {
    constructor(truth, guess, P, sensors, normal) {
      this.truth = truth.slice();
      this.sensors = sensors;
      this.normal = normal;
      // wheels only and the EKF start from the same guess, sensors only never gets one
      this.estimates = { wheels: [guess.slice(), P], sensors: [[0, 0, 0], CANT_LOCATE], ekf: [guess.slice(), P] };
      this.readings = [];
      this.sinceSensed = SENSE_EVERY;    // so the first step takes readings
      this.distance = 0;
      this.trails = { truth: [], wheels: [], sensors: [], ekf: [] };
      this.addToTrails();
    }

    // speed in m/s, turnRate in rad/s, dt in seconds, imuNoise in rad (null = IMU off)
    step(speed, turnRate, dt, wheelNoise, enabled, imuNoise = null) {
      let distance = speed * dt;
      const turn = turnRate * dt;
      let moved = move(this.truth, distance, turn);
      if (Math.abs(moved[0]) > MAP_LIMIT[0] || Math.abs(moved[1]) > MAP_LIMIT[1]) {
        distance = 0;                    // at the edge: can still turn
        moved = move(this.truth, distance, turn);
      }
      this.truth = moved;
      this.distance += Math.abs(distance);

      const std = wheelNoiseStd(distance, turn, wheelNoise);
      const wheelDistance = distance + std * this.normal();
      const wheelTurn = turn + std * this.normal();
      for (const name of ["wheels", "ekf"])
        this.estimates[name] = predict(...this.estimates[name], wheelDistance, wheelTurn, wheelNoise);

      this.sinceSensed += dt;
      if (this.sinceSensed >= SENSE_EVERY) {
        this.sinceSensed = 0;
        this.sense(enabled, imuNoise);
      }
      this.addToTrails();
    }

    sense(enabled, imuNoise) {
      this.readings = takeReadings(this.truth, this.sensors, this.normal)
        .filter((r) => enabled[r[0]] && (r[2] === null || r[2] > MIN_RANGE));
      this.estimates.ekf = correct(...this.estimates.ekf, this.readings, this.sensors, CONSTANT_TRUST);
      let heading = null;
      if (imuNoise !== null) {
        heading = takeHeading(this.truth, imuNoise, this.normal);
        this.estimates.ekf = correctHeading(...this.estimates.ekf, heading, imuNoise, CONSTANT_TRUST);
      }
      this.estimates.sensors = locateWithoutGuess(this.readings, this.sensors, heading, imuNoise);
    }

    addToTrails() {
      this.addToTrail("truth", this.truth);
      for (const name in this.estimates) {
        const [pose, P] = this.estimates[name];
        if (name !== "sensors" || pinnedDown(P)) this.addToTrail(name, pose);
      }
    }

    addToTrail(name, [x, y]) {
      const trail = this.trails[name], end = trail[trail.length - 1];
      if (end && Math.hypot(x - end[0], y - end[1]) < TRAIL_STEP) return;
      trail.push([x, y]);
      if (trail.length > TRAIL_POINTS) trail.shift();    // forget the oldest point
    }
  }

  // ---------- for the page ----------
  // (position error in m, heading error in rad)
  function poseError(pose, truth) {
    return [Math.hypot(pose[0] - truth[0], pose[1] - truth[1]), Math.abs(wrapAngle(pose[2] - truth[2]))];
  }

  // 95% region for the position: half-axes (m) and angle of the long one
  function ellipse95(P) {
    const a = P[0][0], b = (P[0][1] + P[1][0]) / 2, d = P[1][1];
    const mid = (a + d) / 2, spread = Math.hypot((a - d) / 2, b);
    return {
      major: 2.448 * Math.sqrt(Math.max(0, mid + spread)),
      minor: 2.448 * Math.sqrt(Math.max(0, mid - spread)),
      angle: 0.5 * Math.atan2(2 * b, a - d),
    };
  }

  // seeded standard normal samples. Not NumPy's generator, so seeds don't match Python.
  function makeNormal(seed) {
    let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
    const uniform = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  }

  root.EKF = {
    rad, deg, wrapAngle, makeTransform, transformPoint,
    LANDMARKS, TRUE_POSE, IMU_NOISE, START_UNCERTAINTY, CONSTANT_TRUST, MAP_LIMIT, defaultSensors,
    move, expectedReading, takeReadings, measurementJacobian, predict, correct, correctHeading,
    locateWithoutGuess, pinnedDown, DriveSim, poseError, ellipse95, makeNormal,
  };
})(globalThis);
