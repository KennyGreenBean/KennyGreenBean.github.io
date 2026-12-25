/*
  ekf.js: simulator maths only. No drawing, no page access.
  JavaScript port of frames.py, sensors.py, simulate.py, ekf.py and the
  estimators in main.py from https://github.com/KennyGreenBean/2d-robot-sim

  pose    = [x, y, theta]
  P       = 3x3 covariance, as an array of rows
  reading = [sensor index, landmark index, distance, angle]
            distance or angle is null if the sensor doesn't measure it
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

  // ---------- simulate.py ----------
  const LANDMARKS = [
    [-9, 0], [-5, 5], [-5, -5], [-2, 1], [0, 5.5],
    [0, -5.5], [2, -1], [5, 5], [5, -5], [9, 0],
  ];
  const TRUE_POSE = [0, 3, rad(40)];

  function expectedReading(pose, landmark, sensor) {
    const T = matmul(makeTransform(...pose), makeTransform(sensor.x, sensor.y, sensor.theta));
    const p = transformPoint(inverse(T), landmark);
    return [Math.hypot(p[0], p[1]), Math.atan2(p[1], p[0])];
  }

  // normal() returns one standard normal sample; leave it out for perfect readings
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

  function correctOne(guess, P, reading, sensors) {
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

    const PHt = matmul(P, transpose(H));
    const S = matmul(H, PHt).map((row, r) => row.map((v, k) => (r === k ? v + std[r] ** 2 : v)));
    const K = matmul(PHt, invertSmall(S));
    const move = matmul(K, difference);
    const pose = [guess[0] + move[0][0], guess[1] + move[1][0], wrapAngle(guess[2] + move[2][0])];
    const IKH = matmul(K, H).map((row, r) => row.map((v, k) => (r === k ? 1 : 0) - v));
    return [pose, matmul(IKH, P)];
  }

  function correct(guess, P, readings, sensors) {
    return readings.reduce(([g, U], r) => correctOne(g, U, r, sensors), [guess, P]);
  }

  // ---------- estimators from main.py ----------
  const diag = (a, b, c) => [[a, 0, 0], [0, b, 0], [0, 0, c]];
  const START_UNCERTAINTY = diag(0.5 ** 2, 0.5 ** 2, rad(10) ** 2);
  const CANT_LOCATE = diag(1e6, 1e6, 1e6);

  function poseError(pose, truth) {
    return [Math.hypot(pose[0] - truth[0], pose[1] - truth[1]),
      Math.abs(wrapAngle(pose[2] - truth[2]))];
  }

  function poseFromReadings(readings, sensors) {
    const n = readings.length;
    const seen = readings.map(([i, , d, a]) =>
      transformPoint(makeTransform(sensors[i].x, sensors[i].y, sensors[i].theta),
        [d * Math.cos(a), d * Math.sin(a)]));
    const onMap = readings.map((r) => LANDMARKS[r[1]]);
    const mean = (pts) => [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / n);
    const ms = mean(seen), mm = mean(onMap);
    let cross = 0, dot = 0;
    for (let k = 0; k < n; k++) {
      const sx = seen[k][0] - ms[0], sy = seen[k][1] - ms[1];
      const wx = onMap[k][0] - mm[0], wy = onMap[k][1] - mm[1];
      cross += sx * wy - sy * wx;
      dot += sx * wx + sy * wy;
    }
    const theta = Math.atan2(cross, dot);
    const c = Math.cos(theta), s = Math.sin(theta);
    return [mm[0] - (c * ms[0] - s * ms[1]), mm[1] - (s * ms[0] + c * ms[1]), theta];
  }

  function locateWithoutGuess(allReadings, sensors, step = 1e-6) {
    const readings = allReadings.filter((r) => r[2] !== null && r[3] !== null);
    if (new Set(readings.map((r) => r[1])).size < 2) return [[0, 0, 0], CANT_LOCATE];
    const pose = poseFromReadings(readings, sensors);
    const P = diag(0, 0, 0);
    readings.forEach((reading, k) => {
      const sensor = sensors[reading[0]];
      [[2, sensor.rangeNoise], [3, sensor.bearingNoise]].forEach(([which, std]) => {
        const nudged = readings.map((r) => r.slice());
        nudged[k][which] += step;
        const change = poseFromReadings(nudged, sensors).map((v, m) => v - pose[m]);
        change[2] = wrapAngle(change[2]);
        const slope = change.map((v) => v / step);
        for (let r = 0; r < 3; r++)
          for (let c = 0; c < 3; c++) P[r][c] += slope[r] * slope[c] * std * std;
      });
    });
    return [pose, P];
  }

  // did the readings actually locate the robot? (std dev under 5 m and 45 deg)
  function pinnedDown(P) {
    return Math.sqrt(P[0][0]) < 5 && Math.sqrt(P[1][1]) < 5 && Math.sqrt(P[2][2]) < rad(45);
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

  function simulate(truth, guessError, sensors, enabled, seed) {
    const readings = takeReadings(truth, sensors, makeNormal(seed)).filter((r) => enabled[r[0]]);
    const guess = truth.map((v, k) => v + guessError[k]);
    guess[2] = wrapAngle(guess[2]);
    return { readings, guess };
  }

  function runTrials(truth, guessError, sensors, enabled, runs = 200) {
    const errors = { sensorsOnly: [], ekf: [] };
    for (let seed = 0; seed < runs; seed++) {
      const { readings, guess } = simulate(truth, guessError, sensors, enabled, seed);
      const estimates = {
        sensorsOnly: locateWithoutGuess(readings, sensors),
        ekf: correct(guess, START_UNCERTAINTY, readings, sensors),
      };
      for (const name in estimates) {
        const [pose, P] = estimates[name];
        if (pinnedDown(P)) errors[name].push(poseError(pose, truth));
      }
    }
    const summary = { runs };
    for (const name in errors) {
      const list = errors[name], n = list.length;
      const stat = (k) => ({
        mean: list.reduce((sum, e) => sum + e[k], 0) / n,
        worst: list.reduce((max, e) => Math.max(max, e[k]), 0),
      });
      summary[name] = { located: n, position: n ? stat(0) : null, heading: n ? stat(1) : null };
    }
    return summary;
  }

  root.EKF = {
    rad, deg, wrapAngle, makeTransform, transformPoint, inverse, matmul,
    LANDMARKS, TRUE_POSE, START_UNCERTAINTY, defaultSensors,
    expectedReading, takeReadings, measurementJacobian, correctOne, correct,
    poseError, poseFromReadings, locateWithoutGuess, pinnedDown,
    ellipse95, makeNormal, simulate, runTrials,
  };
})(globalThis);
