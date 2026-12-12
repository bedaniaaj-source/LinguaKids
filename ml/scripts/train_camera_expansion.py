"""Train the general camera classifier on the original and expanded photo collections."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits

from .train_camera_10k import encoded, encode_download, evaluated, photo_id, predictions
from .train_school_camera import TARGETS, split_photos, supplement
from .train_visual_search import read_manifest


def vectors_for(session, source, key, *, partition):
    directory, rows = source
    cache = directory / "embeddings"
    cache.mkdir(exist_ok=True)
    if partition == "train":
        return np.concatenate([encoded(session, rows[i:i + 250], cache, key)
                               for i in range(0, len(rows), 250)])
    return encoded(session, rows, cache, key)


def assess(ranked, expected, classifier, school_predictions, school_baseline=None):
    _, _, uncertain = evaluated(
        ranked, expected, classifier["threshold"], classifier["margin"],
    )
    school = classifier["schoolObjects"]
    output = np.where(uncertain, "", ranked[0])
    school_eligible = uncertain
    if school_baseline is not None:
        prior_labels, school_eligible = school_baseline
        output = np.where(np.isin(prior_labels, list(TARGETS)), prior_labels, output)
    recovered = supplement(school_predictions, school_eligible, school["thresholds"], school["margin"])
    output = np.where(recovered, school_predictions[0], output)
    return output == expected, (output != "") & (output != expected)


def summary(expected, correct, wrong):
    uncertain = ~(correct | wrong)
    masks = {"all": np.ones(len(expected), dtype=bool), "other": expected == "other",
             **{label: expected == label for label in sorted(TARGETS)}}
    return {
        label: {"photos": int(mask.sum()), "correct": int((correct & mask).sum()),
                "wrong": int((wrong & mask).sum()), "uncertain": int((uncertain & mask).sum())}
        for label, mask in masks.items()
    }


def prepare_evaluation(session, rows, model_key, baseline, partition):
    vectors = np.concatenate([vectors_for(session, source, model_key, partition=partition) for source in rows])
    expected = np.asarray([row["label"] for _, samples in rows for row in samples])
    school = predictions(vectors, baseline["schoolObjects"])
    original = {**baseline, **baseline.get("schoolBaseline", {})}
    school_base_ranked = predictions(vectors, original)
    _, _, uncertain = evaluated(school_base_ranked, expected, original["threshold"], original["margin"])
    school_baseline = np.where(uncertain, "", school_base_ranked[0]), uncertain
    return vectors, expected, school, school_baseline


def train(learning, labels, validation, baseline):
    vectors, expected, school, school_baseline = validation
    baseline_correct, baseline_wrong = assess(predictions(vectors, baseline), expected, baseline, school,
                                             school_baseline if "schoolBaseline" in baseline else None)
    targets = np.isin(expected, list(TARGETS))
    classes = {label: index for index, label in enumerate(baseline["classes"])}
    previous_weights = np.asarray(baseline["weights"])
    previous_bias = np.asarray(baseline["bias"])
    best = None
    for strength in (8, 30):
        print(f"Fitting {len(labels)} training photos with C={strength}", flush=True)
        learner = LogisticRegression(C=strength, max_iter=550, class_weight="balanced", random_state=382)
        learner.fit(learning, labels)
        fitted = [classes[label] for label in learner.classes_]
        # Softmax is invariant under a shared offset. Align logits on the classes
        # both heads know so the retained rows stay on the same scale.
        centered_weights = learner.coef_ - learner.coef_.mean(axis=0) + previous_weights[fitted].mean(axis=0)
        centered_bias = learner.intercept_ - learner.intercept_.mean() + previous_bias[fitted].mean()
        for blend in (.1, .2, .35, .5, .75):
            weights = previous_weights.copy()
            bias = previous_bias.copy()
            weights[fitted] += blend * (centered_weights - weights[fitted])
            bias[fitted] += blend * (centered_bias - bias[fitted])
            candidate = {**baseline, "weights": weights.round(7).tolist(), "bias": bias.round(7).tolist()}
            ranked = predictions(vectors, candidate)
            for threshold in (.74, .77, .79, .81, .83, .85, .88, .91):
                for margin in (.32, .4, .48):
                    fitted_model = {**candidate, "threshold": threshold, "margin": margin}
                    correct, wrong = assess(ranked, expected, fitted_model, school, school_baseline)
                    if wrong.sum() > baseline_wrong.sum() or (correct & targets).sum() < (baseline_correct & targets).sum():
                        continue
                    score = (int(correct.sum()), -int(wrong.sum()), -blend)
                    if best is None or score > best[0]:
                        best = score, fitted_model
    if best is None:
        raise RuntimeError("The expanded classifier did not meet the baseline on validation photos.")
    return best[1], -best[0][2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expansion", type=Path)
    parser.add_argument("--base", required=True, type=Path)
    parser.add_argument("--school", required=True, type=Path)
    parser.add_argument("--encoder", required=True, type=Path)
    parser.add_argument("--baseline", required=True, type=Path)
    args = parser.parse_args()

    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    groups = {"original": read_manifest(args.base), "expansion": read_manifest(args.expansion)}
    school = split_photos(read_manifest(args.school))
    groups["school"] = [{**row, "split": name} for name, photos in school.items() for row in photos]
    ids = [photo_id(row) for rows in groups.values() for row in rows]
    if len(ids) != len(set(ids)):
        raise ValueError("The combined dataset contains repeated source photo IDs.")
    sources = {"original": args.base, "school": args.school, "expansion": args.expansion}

    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(args.encoder, sess_options=options, providers=["CPUExecutionProvider"])
    model_key = sha256(args.encoder.read_bytes()).hexdigest()
    cache = args.expansion / "embeddings"
    cache.mkdir(exist_ok=True)
    _, expansion_vectors = encode_download(session, args.expansion, cache, model_key, follow=False)

    splits = {
        name: [(sources[group], [row for row in rows if row["split"] == name]) for group, rows in groups.items()]
        for name in ("train", "validation", "test")
    }
    known = set(baseline["classes"])
    labels = np.asarray([row["label"] if row["label"] in known else "other"
                         for _, rows in splits["train"] for row in rows])
    original_train, new_train, school_train = splits["train"]
    learning = np.concatenate([vectors_for(session, original_train, model_key, partition="train"),
                               expansion_vectors,
                               vectors_for(session, school_train, model_key, partition="train")])
    if len(learning) != len(labels) or len(expansion_vectors) != len(new_train[1]):
        raise ValueError("The training vectors do not match the photo manifests.")
    print("Preparing validation photos", flush=True)
    validation = prepare_evaluation(session, splits["validation"], model_key, baseline, "validation")
    with threadpool_limits(limits=3):
        candidate, blend = train(learning, labels, validation, baseline)
    candidate["schoolBaseline"] = baseline.get("schoolBaseline", {
        key: baseline[key] for key in ("weights", "bias", "threshold", "margin")
    })
    del learning

    print("Preparing held-out test photos", flush=True)
    test = prepare_evaluation(session, splits["test"], model_key, baseline, "test")
    metrics = {"photos_by_source": {group: dict(Counter(row["split"] for row in rows)) for group, rows in groups.items()},
               "unique_photos": len(ids), "training_photos": len(labels), "new_head_blend": blend}
    for name, data in (("validation", validation), ("test", test)):
        vectors, expected, school_predictions, school_baseline = data
        metrics[name] = {}
        for model, artifact in (("baseline", baseline), ("candidate", candidate)):
            ranked = predictions(vectors, artifact)
            correct, wrong = assess(ranked, expected, artifact, school_predictions,
                                    school_baseline if "schoolBaseline" in artifact else None)
            metrics[name][model] = summary(expected, correct, wrong)
    candidate["evaluation"] = metrics
    (args.expansion / "expansion-evaluation.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    (args.expansion / "expansion-classifier.json").write_text(json.dumps(candidate, separators=(",", ":")) + "\n",
                                                            encoding="utf-8")
    print(json.dumps(metrics, indent=2), flush=True)


if __name__ == "__main__":
    main()
