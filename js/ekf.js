/*
  ekf.js: simulator maths only. No drawing, no page access.
  JavaScript port of frames.py, sensors.py, simulate.py, ekf.py, sensors_only.py
  and drive.py from https://github.com/KennyGreenBean/2d-robot-sim

  pose    = [x, y, theta]
  reading = [sensor index, landmark index, distance, angle]
            distance or angle is null if the sensor doesn't measure it
  normal  = function that returns one standard normal random sample
*/
(function (root) {
  "use strict";

  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  // ---------- small matrix helpers (arrays of rows) ----------
  const matmul = (A, B) =>
    A.map((row) => B[0].map((_, j) => row.reduce((sum, v, k) => sum + v * B[k][j], 0)));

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

  // A normal EKF also tracks how unsure it is and changes its weights to match. This one
  // doesn't: its trust in the guess never changes, so neither does the balance between
  // guess and sensors.
  // TRUST = how far off we assume the guess is, always (x in m, y in m, heading in rad).
  // Bigger = follow the sensors more, smaller = follow the wheels more.
  const TRUST = [0.08, 0.08, rad(3)];

  // move the guess by what the wheels reported
  const predict = (guess, distance, turn) => move(guess, distance, turn);

  // move the guess part of the way towards one measurement
  // difference = measured - expected, slopes = how the measurement changes with (x, y, theta)
  // weight on the measurement = trust^2 / (trust^2 + noise^2)
  function nudge(guess, difference, slopes, noise) {
    const trust = slopes.map((slope, k) => TRUST[k] ** 2 * slope);
    const total = trust[0] * slopes[0] + trust[1] * slopes[1] + trust[2] * slopes[2] + noise ** 2;
    const [x, y, theta] = guess.map((v, k) => v + (trust[k] / total) * difference);
    return [x, y, wrapAngle(theta)];
  }

  // nudge the guess with every distance and angle to a landmark
  function correct(guess, readings, sensors) {
    for (const [i, j, distance, angle] of readings) {
      const sensor = sensors[i], landmark = LANDMARKS[j];
      if (distance !== null) {
        const expected = expectedReading(guess, landmark, sensor)[0];
        const slopes = measurementJacobian(guess, landmark, sensor)[0];
        guess = nudge(guess, distance - expected, slopes, sensor.rangeNoise);
      }
      if (angle !== null) {
        const expected = expectedReading(guess, landmark, sensor)[1];
        const slopes = measurementJacobian(guess, landmark, sensor)[1];
        guess = nudge(guess, wrapAngle(angle - expected), slopes, sensor.bearingNoise);
      }
    }
    return guess;
  }

  // nudge the guess with the IMU's heading
  const correctHeading = (guess, heading, imuNoise) =>
    nudge(guess, wrapAngle(heading - guess[2]), [0, 0, 1], imuNoise);

  // ---------- sensors_only.py ----------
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

  // pose straight from the readings, or null if they can't locate the robot
  // heading = the IMU's reading, null = no IMU
  function locateWithoutGuess(allReadings, sensors, heading = null) {
    const readings = allReadings.filter((r) => r[2] !== null && r[3] !== null);
    const landmarksSeen = new Set(readings.map((r) => r[1])).size;
    if (landmarksSeen >= 2) return poseFromReadings(readings, sensors);    // these give the heading too
    if (landmarksSeen === 1 && heading !== null) return poseFromReadings(readings, sensors, heading);
    return null;
  }

  // ---------- drive.py ----------
  const SENSE_EVERY = 0.2;       // seconds between sets of landmark readings
  const MIN_RANGE = 0.5;         // ignore closer landmarks (m)
  const TRAIL_STEP = 0.1;        // distance between saved trail points (m)
  const TRAIL_POINTS = 500;      // points kept per trail (about 50 m)
  const MAP_LIMIT = [9.6, 6.6];  // the robot can't drive past this x, y (m)

  class DriveSim {
    constructor(truth, guess, sensors, normal) {
      this.truth = truth.slice();
      this.sensors = sensors;
      this.normal = normal;
      // name -> estimated pose, or null if it can't tell
      // wheels only and the EKF start from the same guess, sensors only never gets one
      this.estimates = { wheels: guess.slice(), sensors: null, ekf: guess.slice() };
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
        this.estimates[name] = predict(this.estimates[name], wheelDistance, wheelTurn);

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
      this.estimates.ekf = correct(this.estimates.ekf, this.readings, this.sensors);
      let heading = null;
      if (imuNoise !== null) {
        heading = takeHeading(this.truth, imuNoise, this.normal);
        this.estimates.ekf = correctHeading(this.estimates.ekf, heading, imuNoise);
      }
      this.estimates.sensors = locateWithoutGuess(this.readings, this.sensors, heading);
    }

    addToTrails() {
      this.addToTrail("truth", this.truth);
      for (const name in this.estimates) {
        if (this.estimates[name] !== null) this.addToTrail(name, this.estimates[name]);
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
    LANDMARKS, TRUE_POSE, IMU_NOISE, TRUST, MAP_LIMIT, defaultSensors,
    move, expectedReading, takeReadings, measurementJacobian, predict, correct, correctHeading,
    locateWithoutGuess, DriveSim, poseError, makeNormal,
  };
})(globalThis);
