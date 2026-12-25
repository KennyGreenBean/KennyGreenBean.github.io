"""
Run random drives in the Python simulator and export them as JSON.

    python tests/export_cases.py path/to/2d-robot-sim

Then serve the site and open tests/index.html to compare the JavaScript with it.
Every random number the Python uses is exported too, so the JavaScript replays the
same drive with the same noise. It never has to match a random generator.
"""
import json
import pathlib
import random
import sys
import types

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
rng = random.Random(8433)
drawn = []


def normal(mean, std):
    drawn.append(rng.gauss(0, 1))
    return mean + std * drawn[-1]


np.random = types.SimpleNamespace(normal=normal, seed=rng.seed)

from drive import CONSTANT_TRUST, DriveSim
from ekf import correct, correct_heading, measurement_jacobian, predict
from sensors import SENSORS, Sensor
from sensors_only import locate_without_guess
from simulate import LANDMARKS, expected_reading, take_readings

START = np.diag([0.5**2, 0.5**2, np.radians(10)**2])


def plain(value):
    return json.loads(json.dumps(value, default=lambda v: v.tolist()))


def random_noise(n):
    for sensor in SENSORS:
        sensor.range_noise = rng.uniform(0.01, 1.0)
        sensor.bearing_noise = float(np.radians(rng.uniform(0.1, 20)))
    if n % 5 == 3:      # some sensors measure only distance or only angle
        SENSORS[rng.randrange(2)].range_noise = None
    if n % 5 == 4:
        SENSORS[rng.randrange(2)].bearing_noise = None
    return [[s.range_noise, s.bearing_noise] for s in SENSORS]


def random_pose():
    return np.array([rng.uniform(-9.5, 9.5), rng.uniform(-6.5, 6.5), rng.uniform(-np.pi, np.pi)])


# single steps, each function on its own
steps = []
for n in range(200):
    noise, truth = random_noise(n), random_pose()
    guess = truth + [rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5), np.radians(rng.uniform(-45, 45))]
    readings = take_readings(truth)
    distance, turn, wheel = rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0, 0.3)
    heading, imu = rng.uniform(-np.pi, np.pi), float(np.radians(rng.uniform(0.1, 30)))
    steps.append(plain({
        "noise": noise, "truth": truth, "guess": guess, "readings": readings,
        "clean": take_readings(truth, noisy=False),
        "expected": expected_reading(guess, LANDMARKS[n % 10], SENSORS[n % 2]),
        "jacobian": measurement_jacobian(guess, LANDMARKS[n % 10], SENSORS[n % 2]),
        "motion": [distance, turn, wheel], "predict": predict(guess, START, distance, turn, wheel),
        "correct": correct(guess, START, readings),
        "correct_fixed": correct(guess, START, readings, CONSTANT_TRUST),
        "heading": [heading, imu], "correct_heading": correct_heading(guess, START, heading, imu),
        "correct_heading_fixed": correct_heading(guess, START, heading, imu, CONSTANT_TRUST),
        "locate": locate_without_guess(readings),
        "locate_imu": locate_without_guess(readings, truth[2] + 0.1, imu),
    }))

# whole drives: random steering, with sensors switching on and off along the way
drives = []
for n in range(24):
    del SENSORS[2:]
    for k in range(n % 5):      # up to 4 added sensors, like main.py's "Add sensor"
        SENSORS.append(Sensor(f"added {k}", x=rng.uniform(-0.4, 0.4), y=rng.uniform(-0.4, 0.4),
                              theta=rng.uniform(-np.pi, np.pi), range_noise=0.2, bearing_noise=0.05,
                              max_range=rng.uniform(1, 15),
                              fov=float(np.radians(rng.choice([10, 90, 200, 360])))))
    random_noise(n)
    truth = random_pose()
    guess = truth + [rng.uniform(-1, 1), rng.uniform(-1, 1), np.radians(rng.uniform(-20, 20))]
    drawn.clear()
    sim = DriveSim(truth, guess, START)
    legs, log = [], []
    for _ in range(110 if n == 0 else 12):      # some long enough to drop old trail points
        leg = [rng.choice([2.0, 2.0, 2.0, 0.0, -2.0]), rng.choice([0.0, 1.0, -1.0]) * float(np.radians(100)),
               rng.uniform(0.008, 0.05), rng.choice([0.0, 0.05, 0.3]),
               [rng.random() < 0.8 for _ in SENSORS],
               float(np.radians(rng.uniform(1, 30))) if rng.random() < 0.7 else None]
        legs.append(leg)
        for _ in range(25):
            sim.step(*leg)
        log.append({"truth": sim.truth, "distance": sim.distance,
                    "seen": [[r[0], r[1]] for r in sim.readings],
                    "trails": [len(t) for t in sim.trails.values()],
                    **{name: list(sim.estimates[name]) for name in sim.estimates}})
    sensors = [{"x": s.x, "y": s.y, "theta": s.theta, "rangeNoise": s.range_noise,
                "bearingNoise": s.bearing_noise, "maxRange": s.max_range, "fov": s.fov} for s in SENSORS]
    drives.append(plain({"sensors": sensors, "truth": truth, "guess": guess, "legs": legs,
                         "drawn": list(drawn), "log": log}))

out = pathlib.Path(__file__).with_name("cases.json")
out.write_text(json.dumps({"trust": plain(CONSTANT_TRUST), "steps": steps, "drives": drives}, separators=(",", ":")))
print(len(steps), "single steps,", len(drives), "drives,", out.stat().st_size, "bytes")
