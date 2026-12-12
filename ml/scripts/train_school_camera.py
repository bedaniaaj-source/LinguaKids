"""Train a four-object specialist on top of the shipped DINOv2 image encoder."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits

from .train_camera_10k import augment_photos, encoded, evaluated, photo_id, predictions
from .train_visual_search import read_manifest


TARGETS = {"eraser", "pencil", "twig broom", "ladle"}
MARGINS = (.12, .22, .32)


def split_photos(rows):
    groups = defaultdict(list)
    seen = set()
    for row in rows:
        if photo_id(row) in seen:
            raise ValueError("The specialist manifest repeats a source photo.")
        seen.add(photo_id(row))
        groups[(row["split"], row["label"], row.get("source_group", row["id"]))].append(row)
    split = {"train": [], "validation": [], "test": []}
    by_label = defaultdict(list)
    for (partition, label, group), examples in groups.items():
        if partition == "test":
            split["test"].extend(examples)
        else:
            by_label[label].append((group, examples))
    for label, sources in sorted(by_label.items()):
        sources.sort(key=lambda item: sha256(item[0].encode()).digest())
        test_count = max(1, round(len(sources) * .15)) if label in TARGETS else 0
        validation_count = max(1, round(len(sources) * .15))
        for index, (_, examples) in enumerate(sources):
            partition = "test" if index < test_count else "validation" if index < test_count + validation_count else "train"
            split[partition].extend(examples)
    return split


def training_examples(embeddings, labels, requested):
    if requested <= len(labels):
        return embeddings, labels
    # Mix only training embeddings of the same object class. This smooths the
    # specialist around real examples without counting blends as new photographs.
    rng = np.random.default_rng(6912)
    remaining = requested - len(labels)
    groups = {label: np.flatnonzero(labels == label) for label in sorted(set(labels))}
    generated_labels = rng.choice(list(groups), size=remaining)
    mixed = np.empty((remaining, embeddings.shape[1]), dtype=np.float32)
    for label, indices in groups.items():
        rows = np.flatnonzero(generated_labels == label)
        first, second = rng.choice(indices, size=(2, len(rows)))
        weight = rng.uniform(.12, .42, size=(len(rows), 1)).astype(np.float32)
        blended = embeddings[first] * (1 - weight) + embeddings[second] * weight
        mixed[rows] = blended / np.maximum(np.linalg.norm(blended, axis=1, keepdims=True), 1e-8)
    return np.concatenate([embeddings, mixed]), np.concatenate([labels, generated_labels])


def calibrate(ranked, expected, eligible, margin):
    labels, scores, margins = ranked
    thresholds = {}
    for label in sorted(TARGETS):
        candidate = (labels == label) & eligible & (margins >= margin)
        options = [.65, .75, .82, .88, .92, .95, .97, .985, .995, 1.01]
        working = [
            (int((candidate & (scores >= value) & (expected == label)).sum()), value)
            for value in options
            if not (candidate & (scores >= value) & (expected != label)).any()
        ]
        thresholds[label] = max(working)[1]
    return thresholds


def supplement(ranked, eligible, thresholds, margin):
    labels, confidence, gap = ranked
    minimum = np.array([thresholds.get(label, 1.01) for label in labels])
    return eligible & (confidence >= minimum) & (gap >= margin)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--base-dataset", required=True, type=Path)
    parser.add_argument("--encoder", required=True, type=Path)
    parser.add_argument("--released", required=True, type=Path)
    parser.add_argument("--training-examples", type=int, default=30_000)
    args = parser.parse_args()
    base = read_manifest(args.base_dataset)
    specialist = split_photos(read_manifest(args.dataset))
    if {photo_id(row) for row in base} & {photo_id(row) for rows in specialist.values() for row in rows}:
        raise ValueError("The extension repeats a photo from the existing dataset.")
    for name, rows in specialist.items():
        print(name, dict(Counter(row["label"] for row in rows)), flush=True)
        if not TARGETS <= {row["label"] for row in rows}:
            raise ValueError(f"Missing a target label in the {name} partition.")

    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(args.encoder, sess_options=options, providers=["CPUExecutionProvider"])
    model_key = sha256(args.encoder.read_bytes()).hexdigest()
    cache = args.dataset / "embeddings"
    cache.mkdir(exist_ok=True)
    released = json.loads(args.released.read_text(encoding="utf-8"))

    grouped_rows = {}
    vectors = {}
    for split in ["train", "validation", "test"]:
        original = [row for row in base if row["split"] == split]
        if split == "train":
            reused = np.concatenate([encoded(session, original[i:i + 250], args.base_dataset / "embeddings", model_key)
                                     for i in range(0, len(original), 250)])
        else:
            reused = encoded(session, original, args.base_dataset / "embeddings", model_key)
        new_rows = specialist[split]
        print(f"Encoding {len(new_rows)} school photo crops in {split}", flush=True)
        extra = encoded(session, new_rows, cache, model_key)
        vectors[split] = np.concatenate([reused, extra])
        grouped_rows[split] = original + new_rows
    labels = {split: np.asarray([row["label"] for row in rows]) for split, rows in grouped_rows.items()}
    learning = np.asarray([label if label in TARGETS else "other" for label in labels["train"]])
    variants = list(augment_photos(
        (row for row in specialist["train"] if row["label"] in TARGETS),
        args.dataset / "training-variants",
    ))
    learning_vectors = vectors["train"]
    learning_labels = learning
    if variants:
        learning_vectors = np.concatenate([learning_vectors, encoded(session, variants, cache, model_key)])
        learning_labels = np.concatenate([learning_labels, [row["label"] for row in variants]])
    training_vectors, training_labels = training_examples(learning_vectors, learning_labels, args.training_examples)
    print(f"Fitting {len(training_labels)} entries from {len(learning)} distinct training photos", flush=True)

    baseline = {split: predictions(vectors[split], released) for split in ("validation", "test")}
    original_result = {split: evaluated(baseline[split], labels[split], released["threshold"], released["margin"])
                       for split in baseline}
    valid = original_result["validation"][2]
    candidates = []
    for strength in (8, 30, 80):
        learner = LogisticRegression(C=strength, max_iter=500, class_weight="balanced", random_state=1103)
        with threadpool_limits(limits=3):
            learner.fit(training_vectors, training_labels)
        head = {"classes": learner.classes_.tolist(), "weights": learner.coef_.round(7).tolist(),
                "bias": learner.intercept_.round(7).tolist()}
        ranked = predictions(vectors["validation"], head)
        for margin in MARGINS:
            thresholds = calibrate(ranked, labels["validation"], valid, margin)
            recovered = supplement(ranked, valid, thresholds, margin)
            candidates.append((int(recovered.sum()), margin, {**head, "margin": margin, "thresholds": thresholds}))
    head = max(candidates, key=lambda item: item[:2])[2]

    before_correct, before_wrong, eligible = original_result["test"]
    ranked = predictions(vectors["test"], head)
    selected = supplement(ranked, eligible, head["thresholds"], head["margin"])
    new_correct = selected & (ranked[0] == labels["test"])
    new_wrong = selected & ~new_correct
    totals = {
        group: {
            "photos": int(mask.sum()),
            "baseline_correct": int((before_correct & mask).sum()),
            "candidate_correct": int(((before_correct | new_correct) & mask).sum()),
            "baseline_wrong": int((before_wrong & mask).sum()),
            "candidate_wrong": int(((before_wrong | new_wrong) & mask).sum()),
        }
        for group, mask in {
            "all": np.ones(len(selected), dtype=bool),
            "other_labels": ~np.isin(labels["test"], list(TARGETS)),
            **{label: labels["test"] == label for label in sorted(TARGETS)},
        }.items()
    }
    metrics = {
        "training_photos": len(learning), "photo_variants": len(variants),
        "augmented_embeddings": len(training_labels) - len(learning_labels),
        "training_entries": len(training_labels), "validation_photos": len(labels["validation"]),
        "new_photos": {split: len(rows) for split, rows in specialist.items()},
        "test": totals,
    }
    (args.dataset / "school-camera-evaluation.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    (args.dataset / "school-camera-candidate.json").write_text(
        json.dumps({**head, "evaluation": metrics}, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(metrics, indent=2), flush=True)


if __name__ == "__main__":
    main()
