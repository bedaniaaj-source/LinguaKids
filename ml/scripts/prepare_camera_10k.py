"""Prepare a balanced, deduplicated Open Images object recognition dataset."""

import argparse
from collections import Counter, defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
import csv
from io import BytesIO
import json
from pathlib import Path
from threading import local
import random
import re

import requests

from .prepare_photo_vocabulary_data import IMAGE_ROOT, crop

ALIASES = {
    "tin can": "can", "mobile phone": "cell phone", "coffee cup": "cup", "mug": "cup",
    "kitchen & dining room table": "dining table", "doughnut": "donut", "grape": "grapes",
    "mason jar": "jar", "computer keyboard": "keyboard", "lemon (fruit)": "lemon",
    "orange (fruit)": "orange", "houseplant": "potted plant", "remote control": "remote",
    "footwear": "shoe", "boot": "shoe", "ball": "sports ball", "tablet computer": "tablet",
    "television": "tv", "wine glass": "wine glass",
}
NEGATIVES = {"building", "cabinetry", "curtain", "door", "shelf", "tree", "window"}
MIN_AREA = .014
MIN_EDGE = .045
SPLITS = (("test", 1000), ("validation", 1000), ("train", 8000))


def read_samples(path):
    content = json.loads(path.read_text(encoding="utf-8-sig"))
    return content["samples"] if isinstance(content, dict) else content


def excluded_ids(manifests):
    found = set()
    for manifest in manifests:
        for row in read_samples(manifest):
            for part in (row.get("id", ""), row.get("image_id", "")):
                found.update(re.findall(r"(?<![0-9a-f])[0-9a-f]{16}(?![0-9a-f])", str(part)))
    return found


def label_map(metadata, vocabulary):
    aliases = {**{label: label for label in vocabulary}, **ALIASES}
    with (metadata / "classes.csv").open(encoding="utf-8-sig", newline="") as stream:
        return {
            code: (aliases.get(name.casefold(), "other"), name)
            for code, name in csv.reader(stream)
            if name.casefold() in NEGATIVES or
            aliases.get(name.casefold()) in vocabulary
        }


def candidates(file, label_codes, excluded):
    source_split = file.stem
    grouped = defaultdict(dict)
    with file.open(encoding="utf-8-sig", newline="") as stream:
        for item in csv.DictReader(stream):
            if any(item.get(key) is None for key in (
                "ImageID", "LabelName", "XMin", "YMin", "XMax", "YMax", "IsGroupOf", "IsDepiction",
            )):
                continue
            image_id = item["ImageID"]
            if image_id in excluded or item["LabelName"] not in label_codes:
                continue
            if item["IsGroupOf"] == "1" or item["IsDepiction"] == "1":
                continue
            left, top, right, bottom = (float(item[key]) for key in ("XMin", "YMin", "XMax", "YMax"))
            width, height = right - left, bottom - top
            area = width * height
            if area < MIN_AREA or min(width, height) < MIN_EDGE:
                continue
            label, original = label_codes[item["LabelName"]]
            previous = grouped[label].get(image_id)
            if previous is None or area > previous[0]:
                grouped[label][image_id] = (area, [left, top, right, bottom], original, source_split)
    return grouped


def choose_disjoint(groups, count, used, split, *, training_label_limit=400):
    rng = random.Random(f"linguakids-10k-v1-{split}")
    queues = {}
    for label in sorted(groups, key=lambda label: (len(groups[label]), label)):
        ids = sorted(groups[label].keys() - used)
        rng.shuffle(ids)
        queues[label] = deque(ids)

    selected = []
    negative = "other"
    desired_negatives = max(1, round(count * .06))
    counts = Counter()
    limits = {
        label: (
            desired_negatives if label == negative else
            training_label_limit if split == "train" else max(1, len(queue) // 5)
        )
        for label, queue in queues.items()
    }

    def take(label):
        queue = queues[label]
        while queue and queue[0] in used:
            queue.popleft()
        if not queue or counts[label] >= limits[label]:
            return False
        image_id = queue.popleft()
        used.add(image_id)
        counts[label] += 1
        _, bounds, original, source_split = groups[label][image_id]
        selected.append({
            "id": image_id, "label": label, "original_label": original, "split": split,
            "source_split": source_split, "dataset": "Open Images V7", "bounds": bounds,
            "url": f"{IMAGE_ROOT}/{source_split}/{image_id}.jpg",
        })
        return True

    if negative in queues:
        while take(negative):
            pass

    while len(selected) < count:
        size = len(selected)
        for label in queues:
            take(label)
            if len(selected) == count:
                return selected
        if len(selected) == size:
            break
    return selected


def write_manifest(path, rows):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--metadata", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--exclude", type=Path, action="append", default=[])
    parser.add_argument("--workers", type=int, default=24)
    for split, count in SPLITS:
        parser.add_argument(f"--{split}-count", type=int, default=count)
    parser.add_argument("--training-label-limit", type=int, default=400)
    parser.add_argument("--training-annotations", type=Path, help="Official train bounding boxes in a file named train.csv.")
    parser.add_argument("--select-only", action="store_true")
    parser.add_argument("--resume", action="store_true", help="Download the saved selection.")
    args = parser.parse_args()
    if min(args.test_count, args.validation_count, args.train_count, args.training_label_limit) < 1:
        parser.error("Split counts and the training label limit must be positive.")
    args.output.mkdir(parents=True, exist_ok=True)
    selection_path = args.output / "selection.json"
    if args.resume:
        selected = read_samples(selection_path)
    else:
        vocabulary = set(json.loads(args.baseline.read_text(encoding="utf-8-sig"))["classes"])
        mappings = label_map(args.metadata, vocabulary)
        used = excluded_ids(args.exclude)
        validation = candidates(args.metadata / "validation.csv", mappings, used)
        test = candidates(args.metadata / "test.csv", mappings, used)
        combined = {
            label: {**test.get(label, {}), **validation.get(label, {})}
            for label in sorted(test.keys() | validation.keys())
        }
        training = candidates(args.training_annotations, mappings, used) if args.training_annotations else combined
        selected = []
        for split, _ in SPLITS:
            count = getattr(args, f"{split}_count")
            # Internal LinguaKids splits. The official Open Images split is recorded separately.
            pool = {"test": test, "validation": combined, "train": training}[split]
            rows = choose_disjoint(pool, count, used, split,
                                   training_label_limit=args.training_label_limit)
            selected.extend(rows)
            print(f"{split}: selected {len(rows)} photos, {len({r['label'] for r in rows})} labels", flush=True)
            if len(rows) != count:
                raise RuntimeError(f"Only {len(rows)} qualifying {split} images for a target of {count}.")
        if len({row["id"] for row in selected}) != len(selected):
            raise ValueError("Duplicate image IDs across the prepared dataset.")
        write_manifest(selection_path, selected)
    if args.select_only:
        return

    workers = local()

    def prepare(row):
        if not hasattr(workers, "session"):
            workers.session = requests.Session()
        for _ in range(3):
            try:
                with workers.session.get(row["url"], timeout=(8, 25)) as response:
                    response.raise_for_status()
                    return crop(row, args.output, source_file=BytesIO(response.content))
            except requests.HTTPError as error:
                status = error.response.status_code
                reason = f"HTTP {status}"
                if status in {403, 404, 410}:
                    break
            except (OSError, ValueError, requests.RequestException) as error:
                reason = type(error).__name__
        return {"error": reason, "id": row["id"]}

    output_manifest = args.output / "samples.json"
    ready = read_samples(output_manifest) if args.resume and output_manifest.is_file() else []
    ready_ids = {row["id"] for row in ready
        if (args.output / row["file"]).is_file() and (args.output / row["file"]).stat().st_size == 224 * 224 * 3}
    ready = [row for row in ready if row["id"] in ready_ids]
    pending = [row for row in selected if row["id"] not in ready_ids]
    failed = Counter()
    if pending:
        print(f"Preparing {len(pending)} remaining photos", flush=True)
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for i, row in enumerate(pool.map(prepare, pending), 1):
            if "error" in row:
                failed[row["error"]] += 1
            else:
                ready.append(row)
            if i % 250 == 0 or i == len(pending):
                print(f"Prepared {len(ready)}/{len(selected)} photos", flush=True)
                write_manifest(output_manifest, ready)
    print("Downloaded by split:", dict(Counter(row["split"] for row in ready)), flush=True)
    print("Unavailable this pass:", dict(failed), flush=True)
    write_manifest(args.output / "download-summary.json", {
        "selected": len(selected), "prepared": len(ready), "attempt_failures": dict(failed),
    })
    if len(ready) < len(selected):
        raise SystemExit(f"Prepared {len(ready)} of {len(selected)} photos. Run with --resume to retry the remaining downloads.")


if __name__ == "__main__":
    main()
