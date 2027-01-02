/*
  kf.js: simulator maths only. No drawing, no page access.
  JavaScript port of frames.py, sensors.py, simulate.py, kf.py, sensors_only.py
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
  // noise = measured from a real robot's camera, see real_data.py
  function defaultSensors() {
    return [
      { name: "front", x: 0.4, y: 0.15, theta: 0,
        rangeNoise: 0.15, bearingNoise: rad(2.6), maxRange: 6, fov: rad(90) },
      { name: "rear", x: -0.3, y: 0, theta: rad(180),
        rangeNoise: 0.15, bearingNoise: rad(2.6), maxRange: 6, fov: rad(90) },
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

  // ---------- kf.py ----------
  // P = 3x3 covariance, how unsure the guess is. The diagonal holds the variances
  // (std dev squared) of x, y and theta.
  // which parts of (x, y, theta) a measurement is about: the rows of H in kf.py
  const POSITION = [0, 1], HEADING = [2];

  // add the movement the wheels reported, and grow P to match
  function predict(guess, P, distance, turn, wheelNoise) {
    const variance = wheelNoiseStd(distance, turn, wheelNoise) ** 2;
    return [move(guess, distance, turn), P.map((row, r) => row.map((v, c) => (r === c ? v + variance : v)))];
  }

  // inverse of a symmetric 1x1 or 2x2 matrix
  function invertSmall(S) {
    if (S.length === 1) return [[1 / S[0][0]]];
    const [[a, b], [c, d]] = S, det = a * d - b * c;
    return [[d / det, -b / det], [-c / det, a / det]];
  }

  // the Kalman filter correction. z = measurement of those parts, variance = how noisy it is
  function update(guess, P, z, parts, variance) {
    let difference = z.map((v, k) => v - guess[parts[k]]);
    if (parts === HEADING) difference = difference.map(wrapAngle);    // 179 and -179 deg are 2 deg apart
    const S = parts.map((r, k) => parts.map((c, m) => P[r][c] + (k === m ? variance : 0)));
    const K = matmul(P.map((row) => parts.map((c) => row[c])), invertSmall(S));
    const [x, y, theta] = guess.map((v, r) => v + K[r].reduce((sum, gain, k) => sum + gain * difference[k], 0));
    const shrink = matmul(K, parts.map((r) => P[r]));                 // K H P
    return [[x, y, wrapAngle(theta)], P.map((row, r) => row.map((v, c) => v - shrink[r][c]))];
  }

  // roughly how noisy the pose from locateWithoutGuess is: variances of [position, heading]
  function poseNoise(readings, sensors, imuNoise) {
    const n = readings.length, seen = readingsInRobotFrame(readings, sensors);
    // one landmark: distance error along the line of sight, angle error sideways. Use the average
    const spot = readings.reduce((sum, [i, , d]) =>
      sum + (sensors[i].rangeNoise ** 2 + (d * sensors[i].bearingNoise) ** 2) / 2, 0) / n;
    const [mx, my] = middleOf(seen);
    // the more spread out the landmarks are, the better the heading
    const heading = countLandmarks(readings) >= 2
      ? spot / seen.reduce((sum, [x, y]) => sum + (x - mx) ** 2 + (y - my) ** 2, 0)
      : imuNoise ** 2;
    // more landmarks average out, but a heading error swings the position around them
    return [spot / n + (heading * (mx * mx + my * my)) / 2, heading];
  }

  // update with the pose the landmarks give (if they give one), then the IMU's heading
  // heading = the IMU's reading, null = no IMU
  function correct(guess, P, readings, sensors, heading, imuNoise) {
    const pose = locateWithoutGuess(readings, sensors, heading);
    if (pose !== null) {
      const full = fullReadings(readings);
      const [positionVar, headingVar] = poseNoise(full, sensors, imuNoise);
      [guess, P] = update(guess, P, pose.slice(0, 2), POSITION, positionVar);
      // with one landmark, the pose's heading is just the IMU's
      if (countLandmarks(full) >= 2) [guess, P] = update(guess, P, [pose[2]], HEADING, headingVar);
    }
    if (heading !== null) [guess, P] = update(guess, P, [heading], HEADING, imuNoise ** 2);
    return [guess, P];
  }

  // ---------- sensors_only.py ----------
  // readings with both a distance and an angle
  const fullReadings = (readings) => readings.filter((r) => r[2] !== null && r[3] !== null);
  const countLandmarks = (readings) => new Set(readings.map((r) => r[1])).size;
  const middleOf = (points) => [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);

  // where each reading says its landmark sits, seen from the robot
  const readingsInRobotFrame = (readings, sensors) => readings.map(([i, , d, a]) =>
    transformPoint(makeTransform(sensors[i].x, sensors[i].y, sensors[i].theta),
      [d * Math.cos(a), d * Math.sin(a)]));

  function poseFromReadings(readings, sensors, heading = null) {
    const n = readings.length;
    const seen = readingsInRobotFrame(readings, sensors);
    const onMap = readings.map((r) => LANDMARKS[r[1]]);
    const ms = middleOf(seen), mm = middleOf(onMap);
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
    const readings = fullReadings(allReadings), landmarksSeen = countLandmarks(readings);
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
  // how unsure the KF is of its starting guess: std dev of (x in m, y in m, heading in rad)
  const START_STD = [0.5, 0.5, rad(15)];

  class DriveSim {
    constructor(truth, guess, sensors, normal) {
      this.truth = truth.slice();
      this.sensors = sensors;
      this.normal = normal;
      // name -> estimated pose, or null if it can't tell
      // wheels only and the KF start from the same guess, sensors only never gets one
      this.estimates = { wheels: guess.slice(), sensors: null, kf: guess.slice() };
      this.P = START_STD.map((std, r) => START_STD.map((_, c) => (r === c ? std ** 2 : 0)));
      this.readings = [];
      this.sinceSensed = SENSE_EVERY;    // so the first step takes readings
      this.distance = 0;
      this.trails = { truth: [], wheels: [], sensors: [], kf: [] };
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
      this.estimates.wheels = move(this.estimates.wheels, wheelDistance, wheelTurn);
      [this.estimates.kf, this.P] = predict(this.estimates.kf, this.P, wheelDistance, wheelTurn, wheelNoise);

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
      const heading = imuNoise === null ? null : takeHeading(this.truth, imuNoise, this.normal);
      [this.estimates.kf, this.P] = correct(this.estimates.kf, this.P, this.readings, this.sensors, heading, imuNoise);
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

  // the ellipse that should hold the robot's true position 95% of the time:
  // [long radius, short radius, angle of the long one], from the x, y part of P
  function positionEllipse(P) {
    const CHI2_95 = 5.991;               // chi-square value for 95% with 2 numbers (x and y)
    const a = P[0][0], b = (P[0][1] + P[1][0]) / 2, d = P[1][1];
    const middle = (a + d) / 2, spread = Math.hypot((a - d) / 2, b);
    const radius = (variance) => Math.sqrt(CHI2_95 * Math.max(variance, 0));
    return [radius(middle + spread), radius(middle - spread), Math.atan2(2 * b, a - d) / 2];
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

  root.KF = {
    rad, deg, wrapAngle, makeTransform, transformPoint,
    LANDMARKS, TRUE_POSE, IMU_NOISE, START_STD, MAP_LIMIT, defaultSensors,
    move, expectedReading, takeReadings, predict, poseNoise, correct,
    locateWithoutGuess, DriveSim, poseError, positionEllipse, makeNormal,
  };
})(globalThis);
