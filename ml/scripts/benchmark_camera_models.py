"""Compare a MobileNetV3-Small head with the released DINOv2 classifier."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from random import Random
from time import perf_counter

import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits

from .train_camera_10k import encoded, photo_id, predictions, report
from .train_visual_search import MEAN, STD, read_manifest


def create_session(path):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def preprocess(path):
    pixels = np.fromfile(path, dtype=np.uint8).reshape(1, 224, 224, 3)
    return (pixels.transpose(0, 3, 1, 2).astype(np.float32) / 255 - MEAN) / STD


def mobile_features(session, rows):
    name = session.get_inputs()[0].name
    features = []
    elapsed = []
    for row in rows:
        pixels = preprocess(row["path"])
        start = perf_counter()
        vector, = session.run(None, {name: pixels})
        elapsed.append(perf_counter() - start)
        vector = vector.reshape(-1)
        features.append(vector / max(np.linalg.norm(vector), 1e-8))
    return np.asarray(features), elapsed


def baseline_latency(session, rows):
    name = session.get_inputs()[0].name
    elapsed = []
    for row in rows:
        pixels = preprocess(row["path"])
        start = perf_counter()
        session.run(None, {name: pixels})
        elapsed.append(perf_counter() - start)
    return elapsed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--mobilenet", required=True, type=Path)
    parser.add_argument("--dinov2", required=True, type=Path)
    parser.add_argument("--baseline", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    released = json.loads(args.baseline.read_text(encoding="utf-8"))
    rows = read_manifest(args.dataset)
    if len(rows) != len({photo_id(row) for row in rows}):
        raise ValueError("Dataset splits share a photo")
    rng = Random(4930)
    training = [row for row in rows if row["split"] == "train"]
    rng.shuffle(training)
    counts = Counter()
    selected = []
    for row in training:
        if counts[row["label"]] < 45:
            selected.append(row)
            counts[row["label"]] += 1
    validation = [row for row in rows if row["split"] == "validation"]
    test = [row for row in rows if row["split"] == "test"]

    mobile = create_session(args.mobilenet)
    baseline = create_session(args.dinov2)
    model_key = sha256(args.dinov2.read_bytes()).hexdigest()
    cache = args.dataset / "embeddings"
    cache.mkdir(exist_ok=True)
    print(f"Embedding {len(selected)} MobileNetV3 training crops", flush=True)
    train_features, _ = mobile_features(mobile, selected)
    validation_features, _ = mobile_features(mobile, validation)
    expected_validation = np.asarray([row["label"] for row in validation])
    baseline_validation = predictions(encoded(baseline, validation, cache, model_key), released)
    wrong_budget = report(baseline_validation, expected_validation, released, by_label=False)["wrong"]
    learner = LogisticRegression(C=20, max_iter=500, class_weight="balanced", random_state=4930)
    with threadpool_limits(limits=3):
        learner.fit(train_features, [row["label"] for row in selected])
    candidate = {"classes": learner.classes_.tolist(), "weights": learner.coef_.round(7).tolist(),
                 "bias": learner.intercept_.round(7).tolist()}
    validation_ranked = predictions(validation_features, candidate)
    settings = []
    for threshold in (.45, .55, .65, .75, .85, .95, .99, 1.0):
        for margin in (.16, .24, .32, .40):
            trial = {**candidate, "threshold": threshold, "margin": margin}
            score = report(validation_ranked, expected_validation, trial, by_label=False)
            if score["wrong"] <= wrong_budget:
                settings.append((score["correct"], -score["wrong"], trial))
    candidate = max(settings, key=lambda item: item[:2])[2]
    print(f"Comparing both models on {len(test)} held-out crops", flush=True)
    expected_test = np.asarray([row["label"] for row in test])
    test_features, mobile_times = mobile_features(mobile, test)
    baseline_ranked = predictions(encoded(baseline, test, cache, model_key), released)
    baseline_times = baseline_latency(baseline, test[:41])[1:]
    metrics = {
        "training_images": len(selected),
        "validation_images": len(validation),
        "DINOv2": report(baseline_ranked, expected_test, released, by_label=False),
        "MobileNetV3": report(predictions(test_features, candidate), expected_test, candidate, by_label=False),
        "median_cpu_inference_ms": {
            "DINOv2": round(1000 * float(np.median(baseline_times)), 2),
            "MobileNetV3": round(1000 * float(np.median(mobile_times[1:41])), 2),
        },
    }
    args.output.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(metrics), flush=True)


if __name__ == "__main__":
    main()
