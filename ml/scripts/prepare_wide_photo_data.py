"""Sample diverse Open Images objects and add selected LVIS object crops."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import json
from pathlib import Path
import random
from urllib.request import urlopen
from PIL import Image

if __package__:
    from .prepare_photo_vocabulary_data import LABEL_ROOT, crop, select_images
else:
    from prepare_photo_vocabulary_data import LABEL_ROOT, crop, select_images


OPEN_IMAGES = {
    "Footwear": "shoe", "Boot": "shoe", "Handbag": "handbag",
    "Backpack": "backpack", "Suitcase": "suitcase", "Box": "box",
    "Container": "other", "Tin can": "can", "Jug": "jug", "Bottle": "bottle",
    "Mug": "cup", "Bowl": "bowl", "Spoon": "spoon", "Fork": "fork",
    "Scissors": "scissors", "Eraser": "eraser", "Pencil case": "pencil case",
    "Ruler": "ruler", "Pen": "pen", "Calculator": "calculator",
    "Book": "book", "Mobile phone": "cell phone", "Laptop": "laptop",
    "Tablet computer": "tablet", "Headphones": "headphones", "Watch": "watch",
    "Apple": "apple", "Banana": "banana", "Sandwich": "sandwich", "Toy": "other",
    "Cat": "cat", "Dog": "dog", "Chair": "chair", "Bicycle": "bicycle",
    "Ball": "sports ball", "Umbrella": "umbrella", "Toothbrush": "toothbrush",
    "Teddy bear": "teddy bear", "Perfume": "other", "Plastic bag": "other",
    "Candle": "other", "Flower": "other", "Human face": "other",
    "Kitchen utensil": "other", "Office supplies": "other",
    "Glove": "other", "Hat": "other", "Remote control": "remote",
}
LVIS = {
    "jar": "jar", "peanut_butter": "jar", "jam": "jar", "pencil": "pencil",
    "shoe": "shoe", "boot": "shoe", "handbag": "handbag",
    "bottle": "bottle", "water_bottle": "bottle", "pill_bottle": "other",
    "can": "can", "canister": "other", "yogurt": "other",
}
COCO_STORAGE = "https://s3.amazonaws.com/images.cocodataset.org"
SMALL_SUPPLIES = {"pencil", "eraser", "ruler", "pen", "pencil case", "calculator", "scissors"}
LVIS_DETAILS = {"pencil": "pencil", "eraser": "eraser", "pencil_box": "pencil case", "calculator": "calculator",
                "scissors": "scissors", "jar": "jar", "peanut_butter": "jar", "water_jug": "jug"}


def annotations_at(path, url):
    if not path.exists():
        with urlopen(url, timeout=90) as response:
            path.write_bytes(response.read())
    return path


def lvis_samples(path, excluded, categories=LVIS, min_area=.014, limit=68):
    data = json.loads(path.read_text(encoding="utf-8"))
    names = {cat["id"]: cat["name"] for cat in data["categories"]}
    images = {image["id"]: image for image in data["images"]}
    groups = defaultdict(dict)
    for row in data["annotations"]:
        name = names[row["category_id"]]
        if name not in categories or row["image_id"] in excluded:
            continue
        image = images[row["image_id"]]
        x, y, w, h = row["bbox"]
        width, height = image["width"], image["height"]
        bounds = [x / width, y / height, (x + w) / width, (y + h) / height]
        area = w * h / (width * height)
        if area < min_area:
            continue
        previous = groups[name].get(image["id"])
        if previous is None or area > previous[0]:
            groups[name][image["id"]] = (area, bounds)
    rng = random.Random(24819)
    used = set()
    for name, group in sorted(groups.items(), key=lambda item: len(item[1])):
        ids = sorted(group.keys() - used)
        rng.shuffle(ids)
        for index, image_id in enumerate(ids[:limit]):
            used.add(image_id)
            image = images[image_id]
            image_path = image["coco_url"].split("images.cocodataset.org/", 1)[-1]
            url = f"{COCO_STORAGE}/{image_path}"
            split = "test" if index % 4 == 3 else "validation"
            yield {"split": split, "label": categories[name], "id": f"lvis-{image_id}",
                   "bounds": group[image_id][1], "url": url, "dataset": "LVIS"}


def prepare_browser_subset(output, samples, per_class=3):
    root = output / "browser"
    (root / "images").mkdir(parents=True, exist_ok=True)
    groups = defaultdict(list)
    for row in samples:
        if row["split"] == "test" and not row.get("small_supply"):
            groups[row["label"]].append(row)
    rng = random.Random(95822)
    manifest = []
    for label, rows in sorted(groups.items()):
        rng.shuffle(rows)
        for row in rows[:16 if label == "other" else per_class]:
            filename = Path(row["file"]).with_suffix(".jpg").name
            image = Image.frombytes("RGB", (224, 224), (output / row["file"]).read_bytes())
            image.save(root / "images" / filename, quality=94)
            manifest.append({"target": {"name": label}, "file": filename, "dataset": row["dataset"]})
    (root / "manifest.json").write_text(json.dumps({"samples": manifest}), encoding="utf-8")
    print(f"Exported {len(manifest)} held-out crops for a browser comparison.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--lvis", type=Path)
    parser.add_argument("--exclude-coco", type=Path, nargs="*", default=[])
    parser.add_argument("--browser-samples", action="store_true", help="Export a held-out focus-frame benchmark.")
    args = parser.parse_args()
    output = args.directory
    output.mkdir(parents=True, exist_ok=True)
    class_path = annotations_at(output / "class-descriptions.csv", f"{LABEL_ROOT}/class-descriptions-boxable.csv")
    with class_path.open(encoding="utf-8", newline="") as handle:
        labels = {code: OPEN_IMAGES[name] for code, name in csv.reader(handle) if name in OPEN_IMAGES}
    samples = []
    seen = set()
    for split, count in (("validation", 48), ("test", 16)):
        annotation = annotations_at(output / f"{split}.csv", f"{LABEL_ROOT}/{split}-annotations-bbox.csv")
        rows = select_images(annotation, split, count, labels, 4)
        for row in sorted(rows, key=lambda item: item["label"] == "other"):
            if row["id"] not in seen:
                samples.append({**row, "dataset": "Open Images"})
                seen.add(row["id"])
    if args.lvis:
        exclude = {row["image_id"] for path in args.exclude_coco
                   for row in json.loads(path.read_text(encoding="utf-8"))["samples"]}
        selected = list(lvis_samples(args.lvis, exclude))
        samples.extend(selected)
        exclude.update(int(row["id"].split("-", 1)[1]) for row in selected)
        samples.extend({**row, "small_supply": True}
                       for row in lvis_samples(args.lvis, exclude, LVIS_DETAILS, min_area=.0018, limit=78))
    supply_labels = {code: label for code, label in labels.items() if label in SMALL_SUPPLIES}
    for split, count in (("validation", 28), ("test", 8)):
        rows = select_images(output / f"{split}.csv", split, count, supply_labels, 4, min_area=.006, min_edge=.03)
        for row in rows:
            if row["id"] not in seen:
                samples.append({**row, "dataset": "Open Images", "small_supply": True})
                seen.add(row["id"])

    def attempt(sample):
        try:
            return crop(sample, output)
        except (OSError, ValueError) as error:
            print(f"Skipped {sample['id']}: {error}", flush=True)
            return None

    with ThreadPoolExecutor(max_workers=12) as executor:
        completed = []
        for index, row in enumerate(executor.map(attempt, samples)):
            if row:
                completed.append(row)
            if (index + 1) % 250 == 0:
                print(f"Processed {index + 1}/{len(samples)} crops", flush=True)
    (output / "samples.json").write_text(json.dumps(completed), encoding="utf-8")
    print(Counter((row["dataset"], row["split"]) for row in completed), flush=True)
    print(f"Prepared {len(completed)} public crops for {len({row['label'] for row in completed})} labels.", flush=True)
    if args.browser_samples:
        prepare_browser_subset(output, completed)


if __name__ == "__main__":
    main()
