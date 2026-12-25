"""
Export random poses, guesses and noisy readings, plus the Python answers, as JSON.

    python tests/export_cases.py path/to/2d-robot-sim

Then serve the site and open tests/index.html to compare the JavaScript with it.
The noise comes from Python's own random module. The readings themselves are
exported, so the JavaScript never has to match a random generator.
"""
import json
import pathlib
import random
import sys
import types

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
rng = random.Random(2084)
np.random = types.SimpleNamespace(normal=rng.gauss, seed=rng.seed)

import matplotlib
matplotlib.use("Agg")
from ekf import correct, measurement_jacobian
from main import START_UNCERTAINTY, locate_without_guess, pinned_down
from sensors import SENSORS
from simulate import LANDMARKS, expected_reading, take_readings

cases = []
for n in range(400):
    noise = []
    for sensor in SENSORS:
        sensor.range_noise = rng.uniform(0.01, 1.0)
        sensor.bearing_noise = float(np.radians(rng.uniform(0.1, 20)))
    if n % 8 == 0:      # some sensors measure only distance or only angle
        SENSORS[rng.randrange(2)].range_noise = None
    if n % 8 == 4:
        SENSORS[rng.randrange(2)].bearing_noise = None
    noise = [[s.range_noise, s.bearing_noise] for s in SENSORS]

    truth = np.array([rng.uniform(-10, 10), rng.uniform(-7, 7), rng.uniform(-np.pi, np.pi)])
    guess = truth + [rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5), np.radians(rng.uniform(-45, 45))]
    readings = take_readings(truth)
    pose, cov = correct(guess.copy(), START_UNCERTAINTY, readings)
    solo_pose, solo_cov = locate_without_guess(readings)
    cases.append({
        "noise": noise, "truth": truth.tolist(), "guess": guess.tolist(),
        "clean": [[i, j, None if d is None else float(d), None if a is None else float(a)]
                  for i, j, d, a in take_readings(truth, noisy=False)],
        "readings": [[i, j, None if d is None else float(d), None if a is None else float(a)]
                     for i, j, d, a in readings],
        "jacobian": measurement_jacobian(guess, LANDMARKS[n % 10], SENSORS[n % 2]).tolist(),
        "expected": [float(v) for v in expected_reading(guess, LANDMARKS[n % 10], SENSORS[n % 2])],
        "ekf": {"pose": pose.tolist(), "cov": cov.tolist(), "located": bool(pinned_down(cov))},
        "sensors_only": {"pose": solo_pose.tolist(), "cov": solo_cov.tolist(),
                         "located": bool(pinned_down(solo_cov))},
    })

out = pathlib.Path(__file__).with_name("cases.json")
out.write_text(json.dumps(cases, separators=(",", ":")))
print(len(cases), "cases,", sum(len(c["readings"]) for c in cases), "readings,", out.stat().st_size, "bytes")
