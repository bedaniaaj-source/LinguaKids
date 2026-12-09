"""Extend LinguaKids' public object crops with an Open Images V7 subset via FiftyOne."""

import argparse
from collections import Counter
import csv
import json
from pathlib import Path

from .prepare_photo_vocabulary_data import LABEL_ROOT, crop, select_images
from .prepare_wide_photo_data import OPEN_IMAGES, annotations_at, prepare_browser_subset


def download_crops(samples, output, download):
    completed = []
    for split in ("validation", "test"):
        rows = [row for row in samples if row["split"] == split]
        if not rows:
            continue
        cache = output / "open-images-v7" / split
        download(cache, split, version="v7", image_ids=[row["id"] for row in rows],
                 label_types=[], num_workers=8)
        for row in rows:
            image_path = cache / "data" / f"{row['id']}.jpg"
            completed.append(crop({
                **row, "dataset": "Open Images", "source_version": "V7",
                "retrieved_with": "FiftyOne",
            }, output, source_file=image_path))
    return completed


def collect_samples(metadata, seen, training_per_class, test_per_class):
    class_path = annotations_at(metadata / "class-descriptions.csv", f"{LABEL_ROOT}/class-descriptions-boxable.csv")
    with class_path.open(encoding="utf-8", newline="") as handle:
        labels = {code: OPEN_IMAGES[name] for code, name in csv.reader(handle) if name in OPEN_IMAGES}
    for split, per_class in (("validation", training_per_class), ("test", test_per_class)):
        path = annotations_at(metadata / f"{split}.csv", f"{LABEL_ROOT}/{split}-annotations-bbox.csv")
        candidates = select_images(path, split, per_class, labels, 3, min_area=.02,
                                   min_edge=.055, exclude_ids=seen)
        for row in sorted(candidates, key=lambda row: row["label"] == "other"):
            if row["id"] not in seen:
                seen.add(row["id"])
                yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Workspace for fetched originals and generated crops.")
    parser.add_argument("--exclude-manifest", type=Path, action="append", required=True,
                        help="Existing samples.json file. Pass one flag for every data set already used.")
    parser.add_argument("--metadata", type=Path,
                        help="Reuse class-descriptions.csv, validation.csv and test.csv from a prior run.")
    parser.add_argument("--training-per-class", type=int, default=16)
    parser.add_argument("--test-per-class", type=int, default=7)
    parser.add_argument("--browser-samples", action="store_true")
    args = parser.parse_args()
    if min(args.training_per_class, args.test_per_class) < 1:
        parser.error("Sample limits must be positive.")

    try:
        from fiftyone.utils.openimages import download_open_images_split
    except ModuleNotFoundError as error:
        if error.name != "fiftyone":
            raise
        parser.exit(1, "Install FiftyOne in the dataset preparation environment first.\n")

    args.output.mkdir(parents=True, exist_ok=True)
    metadata = args.metadata or args.output
    seen = {row["id"] for manifest in args.exclude_manifest
            for row in json.loads(manifest.read_text(encoding="utf-8"))}
    samples = list(collect_samples(metadata, seen, args.training_per_class, args.test_per_class))
    if {row["split"] for row in samples} != {"validation", "test"}:
        parser.exit(1, "The selected data must include images for training and testing.\n")

    completed = download_crops(samples, args.output, download_open_images_split)
    (args.output / "samples.json").write_text(json.dumps(completed), encoding="utf-8")
    print(dict(Counter(row["split"] for row in completed)), flush=True)
    print(f"Prepared {len(completed)} Open Images V7 photos across "
          f"{len({row['label'] for row in completed})} vocabulary groups.", flush=True)
    if args.browser_samples:
        prepare_browser_subset(args.output, completed)


if __name__ == "__main__":
    main()

