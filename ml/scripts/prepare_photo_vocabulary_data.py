"""Select individual Open Images objects for the photo vocabulary classifier."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import io
import json
from pathlib import Path
import random
from urllib.request import urlopen

from PIL import Image


CLASSES = {
    "/m/04dr76w": "bottle",
    "/m/0bt_c3": "book",
    "/m/050k8": "cell phone",
    "/m/025dyy": "other",  # Open Images Box
    "/m/0qjjc": "other",   # Remote control
    "/m/0bh9flk": "other",  # Tablet computer
}
FOOTWEAR_CLASSES = {
    "/m/09j5n": "shoe",
    "/m/01b638": "shoe",  # Open Images Boot
    "/m/080hkjn": "handbag",
    "/m/01940j": "other",  # Backpack
    "/m/01s55n": "other",  # Suitcase
    "/m/0138tl": "other",  # Toy
    "/m/025dyy": "other",  # Box
    "/m/02dl1y": "other",  # Hat
    "/m/0199g": "other",  # Bicycle
    "/m/01c648": "other",  # Laptop
    "/m/01mzpv": "other",  # Chair
    "/m/04dr76w": "other",  # Bottle
    "/m/0bt_c3": "other",  # Book
    "/m/01yrx": "other",  # Cat
    "/m/0bt9lr": "other",  # Dog
}
IMAGE_ROOT = "https://s3.amazonaws.com/open-images-dataset"
LABEL_ROOT = "https://storage.googleapis.com/openimages/v5"


def select_images(path, split, count, classes, negative_limit, min_area=.055, min_edge=.09, exclude_ids=frozenset()):
    groups = defaultdict(dict)
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            category = row["LabelName"]
            if (category not in classes or row["ImageID"] in exclude_ids or
                    any(row[key] == "1" for key in ("IsGroupOf", "IsDepiction"))):
                continue
            bounds = [float(row[key]) for key in ("XMin", "YMin", "XMax", "YMax")]
            left, top, right, bottom = bounds
            size = (right - left) * (bottom - top)
            if size < min_area or min(right - left, bottom - top) < min_edge:
                continue
            key = row["ImageID"]
            existing = groups[category].get(key)
            if existing is None or size > existing[0]:
                groups[category][key] = (size, bounds)
    rng = random.Random(22641)
    samples = []
    for category, rows in groups.items():
        keys = sorted(rows)
        rng.shuffle(keys)
        limit = max(1, count // negative_limit) if classes[category] == "other" else count
        samples.extend({"split": split, "label": classes[category], "id": key, "bounds": rows[key][1]}
                       for key in keys[:limit])
    return samples


def crop(sample, output, *, source_file=None):
    split, image_id = sample["split"], sample["id"]
    left, top, right, bottom = sample["bounds"]
    stem = f"{split}-{image_id}-{sample['label'].replace(' ', '-')}"
    base = output / stem
    target = base.with_suffix(".rgb")
    if not target.is_file() or target.stat().st_size != 224 * 224 * 3:
        if source_file is None:
            url = sample.get("url") or f"{IMAGE_ROOT}/{split}/{image_id}.jpg"
            with urlopen(url, timeout=25) as response:
                source_file = io.BytesIO(response.read())
        with Image.open(source_file) as source:
            width, height = source.size
            pad_x, pad_y = (right - left) * .10, (bottom - top) * .10
            box = (
                max(0, round((left - pad_x) * width)), max(0, round((top - pad_y) * height)),
                min(width, round((right + pad_x) * width)), min(height, round((bottom + pad_y) * height)),
            )
            image = source.crop(box).convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
            temporary = base.with_suffix(".tmp")
            temporary.write_bytes(image.tobytes())
            temporary.replace(target)
    return {**sample, "file": target.name}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--footwear", action="store_true", help="Prepare shoe, handbag, and other object crops.")
    args = parser.parse_args()
    output = args.directory
    output.mkdir(parents=True, exist_ok=True)
    samples = []
    for split, count in (("validation", 100), ("test", 32)):
        annotations = output / f"{split}.csv"
        if not annotations.exists() or annotations.stat().st_size == 0:
            with urlopen(f"{LABEL_ROOT}/{split}-annotations-bbox.csv", timeout=90) as response:
                annotations.write_bytes(response.read())
        classes = FOOTWEAR_CLASSES if args.footwear else CLASSES
        samples.extend(select_images(annotations, split, count, classes, 7 if args.footwear else 3))

    def attempt(sample):
        try:
            return crop(sample, output)
        except (OSError, ValueError) as error:
            print(f"Could not load public image {sample['id']}: {error}", flush=True)
            return None

    if args.footwear:
        # An image can carry both the Footwear and Boot labels.
        samples = list({(row["split"], row["id"]): row for row in reversed(samples)}.values())
    with ThreadPoolExecutor(max_workers=8) as executor:
        completed = [row for row in executor.map(attempt, samples) if row is not None]
    (output / "samples.json").write_text(json.dumps(completed), encoding="utf-8")
    print(f"Prepared {len(completed)} public training and evaluation crops.", flush=True)


if __name__ == "__main__":
    main()
