"""Fit a vocabulary verifier and evaluate on a separate public-image split."""
import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import normalize


ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "apps/linguakids_web/src/object-verifier-model.json")
    parser.add_argument("--wide", action="store_true", help="Require agreement on a mirrored photo before showing a label.")
    parser.add_argument("--extra", type=Path, action="append", default=[],
                        help="Additional workspace with embeddings.json for disjoint images.")
    args = parser.parse_args()
    samples = json.loads((args.directory / "embeddings.json").read_text(encoding="utf-8"))
    seen_ids = {row["id"] for row in samples}
    for directory in args.extra:
        extra = json.loads((directory / "embeddings.json").read_text(encoding="utf-8"))
        extra_ids = {row["id"] for row in extra}
        if seen_ids & extra_ids:
            raise ValueError("An image occurs in more than one embeddings workspace.")
        samples.extend(extra)
        seen_ids.update(extra_ids)
    training = [row for row in samples if row["split"] == "validation"]
    test = [row for row in samples if row["split"] == "test" and not row.get("rotation")]
    alternate_view = "mirror" if args.wide else "counterclockwise"
    rotations = {row["file"]: row["features"]
                 for row in samples if row["split"] == "test" and row.get("rotation") == alternate_view}
    if set(row["id"] for row in training) & set(row["id"] for row in test):
        raise ValueError("Training and evaluation must use separate images.")
    model = LogisticRegression(C=20, max_iter=1000, class_weight="balanced", random_state=22641)
    model.fit(normalize([row["features"] for row in training]), [row["label"] for row in training])
    inputs = normalize([row["features"] for row in test])
    predictions = model.predict(inputs)
    probabilities = model.predict_proba(inputs)
    expected = np.array([row["label"] for row in test])
    threshold = .74 if args.wide else .72
    rotation_threshold = .58 if args.wide else .50
    margins = np.sort(probabilities, axis=1)
    alternate_scores = model.predict_proba(normalize([rotations[row["file"]] for row in test]))
    alternate_labels = model.classes_[np.argmax(alternate_scores, axis=1)]
    confident_alternate = np.max(alternate_scores, axis=1) >= rotation_threshold
    conflict = ((alternate_labels != predictions) | ~confident_alternate) if args.wide else (
        (alternate_labels != predictions) & confident_alternate)
    passed = (margins[:, -1] >= threshold) & (margins[:, -1] - margins[:, -2] >= .30) & ~conflict
    card = passed & (predictions != "other")
    report = {
        "training_images": len({row["id"] for row in training}),
        "training_crops": dict(Counter(row["label"] for row in training)),
        "evaluation": dict(Counter(expected)),
        "correct": int(np.sum(predictions == expected)),
        "cards_shown": int(np.sum(card)),
        "correct_cards": int(np.sum(card & (predictions == expected))),
        "other_withheld": int(np.sum(~card & (expected == "other"))),
        "false_shoes": int(np.sum(card & (predictions == "shoe") & (expected != "shoe"))),
        "training_by_dataset": dict(Counter(row.get("dataset", "Open Images") for row in training if not row.get("rotation"))),
        "evaluation_by_dataset": dict(Counter(row.get("dataset", "Open Images") for row in test)),
        "by_class": {
            label: {"total": int(np.sum(expected == label)),
                    "accepted_correct": int(np.sum(passed & (predictions == expected) & (expected == label)))}
            for label in model.classes_
        },
    }
    artifact = {
        "classes": model.classes_.tolist(), "weights": np.round(model.coef_, 8).tolist(),
        "bias": np.round(model.intercept_, 8).tolist(), "threshold": threshold, "margin": .30,
        "rotationThreshold": rotation_threshold,
        "evaluation": report,
    }
    args.output.write_text(json.dumps(artifact, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
