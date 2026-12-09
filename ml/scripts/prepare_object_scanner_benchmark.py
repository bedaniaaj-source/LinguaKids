"""Prepare an 80-category slice of COCO validation for the browser scanner."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import random
from urllib.request import urlopen

from PIL import Image


ANNOTATIONS = "https://raw.githubusercontent.com/eembc/mlmark/main/datasets/COCO2017/annotations/instances_val2017.json"
ANNOTATION_HASH = "e8c7f7908f1d7278341fae127d0da654f102f11bd7b21d8aeefa635b8c810b6f"
IMAGES = "https://huggingface.co/datasets/merve/coco/resolve/main/val2017"


def choose_samples(data, count):
    names = {row["id"]: row["name"] for row in data["categories"]}
    images = {row["id"]: row for row in data["images"]}
    rows_by_image = defaultdict(list)
    candidates = defaultdict(list)
    for row in data["annotations"]:
        if row["iscrowd"]:
            continue
        image = images[row["image_id"]]
        left, top, width, height = row["bbox"]
        box = [left / image["width"], top / image["height"], width / image["width"], height / image["height"]]
        label = names[row["category_id"]]
        annotation = {"name": label, "box": box}
        rows_by_image[image["id"]].append(annotation)
        if box[2] > .10 and box[3] > .10 and box[2] * box[3] > .025:
            candidates[label].append((image["id"], annotation))

    rng = random.Random(13031)
    selected = set()
    for label in sorted(names.values(), key=lambda name: (len(candidates[name]), name)):
        rows = list(candidates[label])
        rng.shuffle(rows)
        top = []
        for image_id, target in rows:
            if image_id not in selected and all(image_id != key for key, _ in top):
                top.append((image_id, target))
            if len(top) == count + 2:
                break
        for image_id, target in top:
            selected.add(image_id)
            image = images[image_id]
            yield {"file": image["file_name"], "image_id": image_id, "license_id": image["license"],
                   "target": target, "annotations": rows_by_image[image_id]}


def download(row, root):
    path = root / "images" / row["file"]
    if path.exists():
        return row
    try:
        with urlopen(f"{IMAGES}/{row['file']}", timeout=35) as response:
            raw = response.read()
        with Image.open(io.BytesIO(raw)) as image:
            image.thumbnail((768, 768), Image.Resampling.LANCZOS)
            image.convert("RGB").save(path, quality=90)
        return row
    except (OSError, ValueError) as error:
        print(f"Skipping COCO image {row['image_id']}: {error}", flush=True)
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--per-class", type=int, default=2)
    parser.add_argument("--reserve", action="store_true", help="Use the alternate images for an independent check.")
    args = parser.parse_args()
    if args.per_class < 1:
        parser.error("--per-class must be at least 1")
    root = args.directory
    (root / "images").mkdir(parents=True, exist_ok=True)
    path = root / "instances_val2017.json"
    if not path.exists():
        with urlopen(ANNOTATIONS, timeout=90) as response:
            path.write_bytes(response.read())
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != ANNOTATION_HASH:
        raise ValueError("COCO validation annotations failed the checksum.")
    annotations = json.loads(raw)
    counts = Counter()
    samples, reserve = [], []
    pending = list(choose_samples(annotations, args.per_class))
    with ThreadPoolExecutor(max_workers=8) as executor:
        for row in executor.map(lambda row: download(row, root), pending):
            if row is None:
                continue
            label = row["target"]["name"]
            if counts[label] < args.per_class:
                samples.append(row)
            else:
                reserve.append(row)
            counts[label] += 1
    selected = reserve if args.reserve else samples
    manifest = "reserve.json" if args.reserve else "manifest.json"
    (root / manifest).write_text(json.dumps({"samples": selected, "licenses": annotations["licenses"]}),
                                        encoding="utf-8")
    categories = {row["target"]["name"] for row in selected}
    print(f"Prepared {len(selected)} images across {len(categories)} categories.", flush=True)


if __name__ == "__main__":
    main()
