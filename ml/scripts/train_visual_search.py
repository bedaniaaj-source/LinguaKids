"""Fit and evaluate the DINOv2 object classifier using labeled photo crops."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import json
from pathlib import Path
import random

import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import normalize

from .prepare_photo_vocabulary_data import crop, select_images


EXTRA_OBJECTS = {
    "Glasses": "glasses", "Flashlight": "flashlight", "Stapler": "stapler", "Guitar": "guitar",
    "Kettle": "kettle", "Grape": "grapes", "Lemon": "lemon", "Soap dispenser": "soap dispenser",
    "Flower": "flower", "Camera": "camera", "Mango": "mango", "Pineapple": "pineapple",
    "Watermelon": "watermelon", "Helmet": "helmet",
    "Common sunflower": "flower", "Teapot": "teapot", "Mug": "mug",
    "Paper towel": "paper towel", "Pillow": "pillow", "Sandal": "sandal",
    "Drinking straw": "drinking straw", "Hair dryer": "hair dryer",
    "Plastic bag": "plastic bag", "Bread": "bread", "Candle": "candle",
    "Lamp": "lamp", "Envelope": "envelope",
}
MEAN = np.array([.485, .456, .406], dtype=np.float32).reshape(1, 3, 1, 1)
STD = np.array([.229, .224, .225], dtype=np.float32).reshape(1, 3, 1, 1)
MIN_SCORE = .72
MIN_MARGIN = .25


def read_manifest(directory):
    return [
        {**row, "path": directory / row["file"]}
        for row in json.loads((directory / "samples.json").read_text(encoding="utf-8"))
    ]


def download_extra(metadata, output, excluded):
    output.mkdir(parents=True, exist_ok=True)
    with (metadata / "class-descriptions.csv").open(encoding="utf-8", newline="") as stream:
        classes = {code: EXTRA_OBJECTS[label] for code, label in csv.reader(stream) if label in EXTRA_OBJECTS}
    rows = []
    for split, limit in (("validation", 40), ("test", 12)):
        for row in select_images(metadata / f"{split}.csv", split, limit, classes, 1,
                                 min_area=.012, min_edge=.035, exclude_ids=excluded):
            if row["id"] not in excluded:
                excluded.add(row["id"])
                rows.append({**row, "dataset": "Open Images V7 expansion"})

    def fetch(row):
        try:
            return crop(row, output)
        except (OSError, ValueError) as error:
            print(f"Skipped {row['id']}: {error}", flush=True)
            return None

    with ThreadPoolExecutor(max_workers=10) as executor:
        completed = [row for row in executor.map(fetch, rows) if row]
    train_counts = Counter(row["label"] for row in completed if row["split"] == "validation")
    test_counts = Counter(row["label"] for row in completed if row["split"] == "test")
    kept = [row for row in completed if train_counts[row["label"]] >= 10 and test_counts[row["label"]] >= 3]
    (output / "samples.json").write_text(json.dumps(kept), encoding="utf-8")
    print(f"Prepared {len(kept)} extra Open Images crops across {len({row['label'] for row in kept})} labels.", flush=True)


def sample_by_label(rows, limit):
    groups = defaultdict(list)
    for row in rows:
        groups[row["label"]].append(row)
    rng = random.Random(20261201)
    return [
        row for _, group in sorted(groups.items())
        for row in rng.sample(group, min(len(group), limit))
    ]


def features(session, rows):
    parts = []
    for start in range(0, len(rows), 10):
        batch = rows[start:start + 10]
        pixels = np.stack([np.frombuffer(row["path"].read_bytes(), dtype=np.uint8).reshape(224, 224, 3) for row in batch])
        data = (pixels.transpose(0, 3, 1, 2).astype(np.float32) / 255 - MEAN) / STD
        (tokens,) = session.run(["last_hidden_state"], {"pixel_values": data})
        parts.append(tokens[:, 0, :])
        if start % 100 == 0:
            print(f"Embedded {start + len(batch)}/{len(rows)} photos", flush=True)
    return normalize(np.concatenate(parts))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--data", type=Path, action="append", required=True)
    parser.add_argument("--prepare-extra", type=Path, help="Directory with Open Images validation/test box annotations.")
    parser.add_argument("--train-per-class", type=int, default=50)
    parser.add_argument("--test-per-class", type=int, default=18)
    args = parser.parse_args()
    rows = [row for directory in args.data for row in read_manifest(directory)]
    ids = {row["id"] for row in rows}
    if len(ids) != len(rows):
        raise ValueError("Duplicate photo or video IDs across input data.")
    if args.prepare_extra:
        download_extra(args.prepare_extra, args.output, ids)
        return
    if not args.model:
        parser.error("--model is required to fit the classifier.")
    training = sample_by_label([row for row in rows if row["split"] == "validation"], args.train_per_class)
    test = sample_by_label([row for row in rows if row["split"] == "test"], args.test_per_class)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(args.model), sess_options=options, providers=["CPUExecutionProvider"])
    x = features(session, training)
    labels = [row["label"] for row in training]
    model = LogisticRegression(C=15, max_iter=600, class_weight="balanced", random_state=382)
    model.fit(x, labels)
    probabilities = model.predict_proba(features(session, test))
    expected = np.asarray([row["label"] for row in test])
    predicted = model.classes_[probabilities.argmax(axis=1)]
    top = np.sort(probabilities, axis=1)[:, -2:]
    show = (predicted != "other") & (top[:, 1] >= MIN_SCORE) & (top[:, 1] - top[:, 0] >= MIN_MARGIN)
    report = {
        "train_photos": len(training),
        "test_photos": len(test),
        "labels": len(model.classes_) - int("other" in model.classes_),
        "correct": int(np.sum(show & (expected == predicted))),
        "wrong": int(np.sum(show & (expected != predicted))),
        "uncertain": int(np.sum(~show)),
        "unknown_photos": int(np.sum(expected == "other")),
        "unknown_guesses": int(np.sum(show & (expected == "other"))),
        "training_sources": dict(Counter(row["dataset"] for row in training)),
        "test_sources": dict(Counter(row["dataset"] for row in test)),
    }
    artifact = {
        "classes": model.classes_.tolist(), "weights": model.coef_.round(7).tolist(),
        "bias": model.intercept_.round(7).tolist(), "threshold": MIN_SCORE, "margin": MIN_MARGIN,
        "evaluation": report,
    }
    args.output.write_text(json.dumps(artifact, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    main()
