"""Extend the camera's DINOv2 classifier and benchmark it on unseen photo crops."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from time import monotonic, sleep

import numpy as np
import onnxruntime as ort
from scipy.special import softmax
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits

from .train_visual_search import features, read_manifest


def photo_id(row):
    image_id = str(row["id"])
    for prefix in ("lvis-", "coco17-"):
        if image_id.startswith(prefix):
            return f"coco-{int(image_id.removeprefix(prefix))}"
    return image_id


def unique_rows(rows, excluded=()):
    seen = set(excluded)
    for row in rows:
        image_id = photo_id(row)
        if image_id not in seen:
            seen.add(image_id)
            yield row


def encoded(session, rows, cache, model_key):
    if not rows:
        raise ValueError("No photos available for an evaluation split.")
    filenames = [str(row["path"].resolve()) for row in rows]
    key = sha256((model_key + "\n" + "\n".join(filenames)).encode()).hexdigest()
    file = cache / f"{key}.npy"
    if file.exists():
        return np.load(file)
    result = features(session, rows)
    np.save(file, result)
    return result


def encode_download(session, dataset, cache, model_key, follow):
    expected_size = len(json.loads((dataset / "selection.json").read_text(encoding="utf-8")))
    vectors = []
    previous_count = 0
    last_update = monotonic()
    while True:
        rows = read_manifest(dataset)
        finished = len(rows) >= expected_size or not follow
        training = [row for row in rows if row["split"] == "train"]
        for start in range(250 * len(vectors), len(training), 250):
            group = training[start:start + 250]
            if len(group) < 250 and not finished:
                break
            print(f"Encoding new training photos {start + 1}–{start + len(group)}", flush=True)
            vectors.append(encoded(session, group, cache, model_key))
        if finished:
            return rows, np.concatenate(vectors)
        if len(rows) > previous_count:
            previous_count = len(rows)
            last_update = monotonic()
        elif monotonic() - last_update > 240:
            raise TimeoutError(f"Download paused at {len(rows)} of {expected_size} photos.")
        sleep(5)


def predictions(embeddings, artifact):
    classes = np.asarray(artifact["classes"])
    probs = softmax(embeddings @ np.asarray(artifact["weights"]).T + artifact["bias"], axis=1)
    positions = np.argmax(probs, axis=1)
    top_two = np.sort(probs, axis=1)[:, -2:]
    return classes[positions], top_two[:, 1], top_two[:, 1] - top_two[:, 0]


def evaluated(results, expected, threshold, margin):
    labels, scores, margins = results
    accepted = (labels != "other") & (scores >= threshold) & (margins >= margin)
    return accepted & (labels == expected), accepted & (labels != expected), ~accepted


def report(results, expected, artifact, *, by_label=True):
    correct, wrong, uncertain = evaluated(results, expected, artifact["threshold"], artifact["margin"])
    totals = {"photos": len(expected), "correct": int(correct.sum()), "wrong": int(wrong.sum()),
              "uncertain": int(uncertain.sum()), "unknown_guesses": int(wrong[expected == "other"].sum())}
    if by_label:
        totals["by_label"] = {
            label: dict(zip(("photos", "correct", "wrong", "uncertain"),
                            (int(rows.sum()), int(correct[rows].sum()),
                             int(wrong[rows].sum()), int(uncertain[rows].sum()))))
            for label in sorted(set(expected))
            for rows in [expected == label]
        }
    return totals


def fit_candidate(learning, labels, validation, expected, baseline):
    baseline_metrics = report(predictions(validation, baseline), expected, baseline, by_label=False)
    candidates = []
    for strength in (15, 60):
        learner = LogisticRegression(C=strength, max_iter=900, class_weight="balanced", random_state=382)
        with threadpool_limits(limits=3):
            learner.fit(learning, labels)
        artifact = {
            "classes": learner.classes_.tolist(), "weights": learner.coef_.round(7).tolist(),
            "bias": learner.intercept_.round(7).tolist(),
        }
        ranked = predictions(validation, artifact)
        for threshold in (.62, .67, .72, .77, .82):
            for margin in (.20, .25, .30):
                setting = {**artifact, "threshold": threshold, "margin": margin}
                metrics = report(ranked, expected, setting, by_label=False)
                if metrics["wrong"] <= baseline_metrics["wrong"]:
                    candidates.append((metrics["correct"], -metrics["wrong"], threshold, margin, setting))
    if not candidates:
        raise RuntimeError("No candidate matched the baseline validation error count.")
    return max(candidates, key=lambda candidate: candidate[:4])[-1], baseline_metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--seed", type=Path, action="append", default=[])
    parser.add_argument("--seed-only", action="store_true")
    parser.add_argument("--follow-download", action="store_true")
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    known = set(baseline["classes"])

    old = [row for directory in args.seed for row in read_manifest(directory) if row["label"] in known]
    legacy_test = list(unique_rows(row for row in old if row["split"] == "test"))
    holdout = {photo_id(row) for row in legacy_test}
    old_train = list(unique_rows((row for row in old if row["split"] == "validation"), holdout))
    cache = args.dataset / "embeddings"
    cache.mkdir(exist_ok=True)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(args.model), sess_options=options, providers=["CPUExecutionProvider"])
    model_key = sha256(args.model.read_bytes()).hexdigest()

    print(f"Preparing {len(old_train)} previous training photos and {len(legacy_test)} regression photos", flush=True)
    old_vectors = encoded(session, old_train, cache, model_key)
    regression = encoded(session, legacy_test, cache, model_key)
    if args.seed_only:
        return

    new, new_vectors = encode_download(session, args.dataset, cache, model_key, args.follow_download)
    if len(new) != len({photo_id(row) for row in new}):
        raise ValueError("A new image appears more than once.")
    if {photo_id(row) for row in new} & {photo_id(row) for row in old}:
        raise ValueError("New and previous samples overlap.")
    training = [row for row in new if row["split"] == "train"]
    validation = [row for row in new if row["split"] == "validation"]
    test = [row for row in new if row["split"] == "test"]
    labels = [row["label"] for row in old_train + training]
    if missing := known - set(labels):
        raise ValueError(f"Training lacks existing camera labels: {sorted(missing)}")

    expected_validation = np.asarray([row["label"] for row in validation])
    expected_test = np.asarray([row["label"] for row in test])
    expected_regression = np.asarray([row["label"] for row in legacy_test])
    validation_vectors = encoded(session, validation, cache, model_key)
    artifact, validation_baseline = fit_candidate(
        np.concatenate([old_vectors, new_vectors]), labels,
        validation_vectors, expected_validation, baseline,
    )
    print("Evaluating the candidate on unseen photos", flush=True)
    test_vectors = encoded(session, test, cache, model_key)
    metrics = {
        "new_images": dict(Counter(row["split"] for row in new)),
        "train_total": len(labels),
        "training_by_label": dict(sorted(Counter(labels).items())),
        "validation": {
            "baseline": validation_baseline,
            "candidate": report(predictions(validation_vectors, artifact),
                                expected_validation, artifact, by_label=False),
        },
        "new_test": {
            "baseline": report(predictions(test_vectors, baseline), expected_test, baseline),
            "candidate": report(predictions(test_vectors, artifact), expected_test, artifact),
        },
        "regression_test": {
            "baseline": report(predictions(regression, baseline), expected_regression, baseline),
            "candidate": report(predictions(regression, artifact), expected_regression, artifact),
        },
    }
    artifact["evaluation"] = metrics
    (args.dataset / "camera-classifier-candidate.json").write_text(
        json.dumps(artifact, separators=(",", ":")) + "\n", encoding="utf-8",
    )
    (args.dataset / "evaluation.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    for split in ("new_test", "regression_test"):
        print(split, {name: {k: v for k, v in values.items() if k != "by_label"}
                      for name, values in metrics[split].items()}, flush=True)


if __name__ == "__main__":
    main()

