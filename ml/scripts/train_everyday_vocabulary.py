"""Fit and evaluate an everyday vocabulary head for the shipped DINOv2 encoder."""

import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import normalize

MEAN = np.array([.485, .456, .406], dtype=np.float32)
STD = np.array([.229, .224, .225], dtype=np.float32)
THRESHOLD = .82
MARGIN = .26
ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "apps/linguakids_web/public/assets/object-detector/dinov2-small"


def image_features(samples, directory, encoder, threads):
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    model = ort.InferenceSession(str(encoder), options, providers=["CPUExecutionProvider"])
    features = []
    for index, row in enumerate(samples, 1):
        rgb = np.fromfile(directory / row["file"], dtype=np.uint8).reshape(224, 224, 3)
        standardized = (rgb.astype(np.float32) / 255 - MEAN) / STD
        pixels = np.ascontiguousarray(standardized.transpose(2, 0, 1)[None])
        embedding, = model.run(["last_hidden_state"], {"pixel_values": pixels})
        features.append(embedding[0, 0])
        if index % 100 == 0 or index == len(samples):
            print(f"Embedded {index}/{len(samples)} photos", flush=True)
    return normalize(np.asarray(features))


def predict(head, features):
    logits = features @ np.asarray(head["weights"]).T + head["bias"]
    scores = np.exp(logits - logits.max(axis=1, keepdims=True))
    scores /= scores.sum(axis=1, keepdims=True)
    first, second = np.argsort(scores, axis=1)[:, -2:][:, ::-1].T
    lead = scores[np.arange(len(scores)), first]
    runner_up = scores[np.arange(len(scores)), second]
    return np.where((lead >= head["threshold"]) & (lead - runner_up >= head["margin"]),
                    np.asarray(head["classes"])[first], "other")


def summarize(prediction, expected):
    return {
        "correct": int(np.sum((prediction == expected) & (expected != "other"))),
        "wrong": int(np.sum((prediction != expected) & (prediction != "other"))),
        "retake": int(np.sum((prediction == "other") & (expected != "other"))),
        "other_withheld": int(np.sum((expected == "other") & (prediction == "other"))),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--extra-data", type=Path, action="append", default=[],
                        help="Additional directories with fresh RGB crops and samples.json.")
    parser.add_argument("--encoder", type=Path, default=MODELS / "model_quantized.onnx")
    parser.add_argument("--baseline", type=Path, default=MODELS / "classifier.json")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    directories = [args.directory, *args.extra_data]
    batches = [json.loads((directory / "samples.json").read_text(encoding="utf-8"))
               for directory in directories]
    samples = [row for batch in batches for row in batch]
    source_ids = {str(row["id"]).removeprefix("lvis-").removeprefix("coco17-") for row in samples}
    if len(source_ids) != len(samples):
        raise ValueError("Photo IDs must be unique across training and testing.")
    labels = np.array([row["label"] for row in samples])
    train = np.array([row["split"] == "validation" for row in samples])
    if set(labels[train]) != set(labels[~train]) or len(set(labels)) < 2:
        raise ValueError("Every label must have disjoint training and test examples.")
    features = np.concatenate([image_features(batch, directory, args.encoder, args.threads)
                               for batch, directory in zip(batches, directories)])
    predictor = LogisticRegression(C=20, max_iter=1000, class_weight="balanced", random_state=51831)
    predictor.fit(features[train], labels[train])
    head = {"classes": predictor.classes_.tolist(), "weights": np.round(predictor.coef_, 7).tolist(),
            "bias": np.round(predictor.intercept_, 7).tolist(), "threshold": THRESHOLD, "margin": MARGIN}
    test_features, expected = features[~train], labels[~train]
    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    before = predict(baseline, test_features)
    # Treat predictions matching the source annotation of a negative as a valid existing label.
    prior_labels = np.array([row.get("original_label", row["label"]) for row in samples])[~train]
    before = np.where((expected == "other") & (before == prior_labels), "other", before)
    after = predict(head, test_features)
    report = {
        "training_images": int(sum(train)), "test_images": int(sum(~train)),
        "sources": dict(Counter(row["dataset"] for row in samples)),
        "baseline_on_same_crops": summarize(before, expected),
        "everyday_head_on_same_crops": summarize(after, expected),
        "by_label": {label: {"test_images": int(sum(expected == label)),
                             **summarize(after[expected == label], expected[expected == label])}
                     for label in predictor.classes_},
    }
    head["evaluation"] = report
    # The old DINOv2 head stays in place and continues to cover the existing vocabulary.
    args.output.write_text(json.dumps(head, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    main()
