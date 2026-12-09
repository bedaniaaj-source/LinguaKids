"""Prepare distinct COCO object crops and Objectron camera frames for the scanner."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import random
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from PIL import Image

from .prepare_photo_vocabulary_data import crop
from .prepare_wide_photo_data import COCO_STORAGE, prepare_browser_subset


COCO_CLASSES = {
    "apple", "backpack", "banana", "bench", "bicycle", "book", "bottle", "bowl", "broccoli", "bus", "cake",
    "car", "carrot", "cat", "cell phone", "chair", "clock", "couch", "cup", "dining table", "dog", "donut",
    "fork", "handbag", "keyboard", "kite", "laptop", "motorcycle", "mouse", "orange", "pizza", "potted plant",
    "remote", "sandwich", "scissors", "spoon", "sports ball", "suitcase", "teddy bear", "toothbrush", "truck",
    "tv", "umbrella", "vase",
}
# Objectron's bike group contains both bicycles and motorcycles.
OBJECTRON = {"book": "book", "bottle": "bottle", "cereal_box": "box", "chair": "chair", "cup": "cup",
             "laptop": "laptop", "shoe": "shoe"}
BUCKET = "https://storage.googleapis.com/objectron/"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def excluded_coco_ids(manifests):
    for path in manifests:
        data = read_json(path)
        for row in data if isinstance(data, list) else data["samples"]:
            image_id = row.get("image_id", row.get("id", ""))
            if isinstance(image_id, int) or (isinstance(image_id, str) and re.fullmatch(r"lvis-\d+", image_id)):
                yield int(str(image_id).removeprefix("lvis-"))


def coco_candidates(path, excluded, train_count, test_count):
    data = read_json(path)
    classes = {row["id"]: row["name"] for row in data["categories"] if row["name"] in COCO_CLASSES}
    images = {row["id"]: row for row in data["images"]}
    grouped = defaultdict(dict)
    for row in data["annotations"]:
        image_id, label = row["image_id"], classes.get(row["category_id"])
        if not label or row["iscrowd"] or image_id in excluded:
            continue
        image = images[image_id]
        x, y, width, height = row["bbox"]
        image_width, image_height = image["width"], image["height"]
        if min(width / image_width, height / image_height) < .07 or width * height < .025 * image_width * image_height:
            continue
        bounds = [x / image_width, y / image_height, (x + width) / image_width, (y + height) / image_height]
        area = row["area"] / (image_width * image_height)
        if area > grouped[label].get(image_id, (0,))[0]:
            grouped[label][image_id] = (area, bounds)
    rng = random.Random(120126)
    used = set(excluded)
    for label, group in sorted(grouped.items(), key=lambda item: (len(item[1]), item[0])):
        ids = sorted(group.keys() - used)
        rng.shuffle(ids)
        for index, image_id in enumerate(ids[:train_count + test_count]):
            used.add(image_id)
            yield {"id": f"coco17-{image_id}", "image_id": image_id, "label": label,
                   "split": "test" if index < test_count else "validation", "bounds": group[image_id][1],
                   "url": f"{COCO_STORAGE}/val2017/{images[image_id]['file_name']}", "dataset": "COCO 2017"}


def read_objectron_records(name, count, example):
    request = Request(BUCKET + name, headers={"Range": f"bytes=0-{12 * 1024 * 1024 - 1}"})
    with urlopen(request, timeout=35) as stream:
        for _ in range(count):
            header = stream.read(12)
            if len(header) < 12:
                break
            length = int.from_bytes(header[:8], "little")
            if not 0 < length < 4 * 1024 * 1024:
                raise ValueError("Unexpected Objectron TFRecord length")
            record = stream.read(length)
            if len(record) != length or len(stream.read(4)) != 4:
                break
            yield example.FromString(record).features.feature


def objectron_rows(category, source_split, shard_limit, output, example):
    prefix = f"v1/records_shuffled/{category}/{category}_{source_split}-"
    query = urlencode({"prefix": prefix, "maxResults": 1})
    with urlopen("https://storage.googleapis.com/storage/v1/b/objectron/o?" + query, timeout=30) as upstream:
        first = json.load(upstream)["items"][0]["name"]
    shard_count = int(first.rsplit("-", 1)[1])
    indexes = random.Random(38011).sample(range(shard_count), min(shard_count, shard_limit))
    videos = set()
    for index in indexes:
        name = f"{prefix}{index:05d}-of-{shard_count:05d}"
        try:
            for frame in read_objectron_records(name, 14, example):
                video = frame["image/filename"].bytes_list.value[0].decode()
                if video in videos:
                    continue
                points = frame["point_2d"].float_list.value
                visible = frame["object/visibility"].float_list.value
                boxes = []
                for object_index, visibility in enumerate(visible):
                    if visibility < .7:
                        continue
                    coordinates = points[object_index * 27:(object_index + 1) * 27]
                    if len(coordinates) != 27:
                        continue
                    xs, ys = coordinates[3::3], coordinates[4::3]
                    left, right, top, bottom = max(0, min(xs)), min(1, max(xs)), max(0, min(ys)), min(1, max(ys))
                    area = (right - left) * (bottom - top)
                    if right > left and bottom > top and .045 <= area <= .85:
                        boxes.append((area, [left, top, right, bottom]))
                if not boxes:
                    continue
                source = io.BytesIO(frame["image/encoded"].bytes_list.value[0])
                row = {"id": "objectron-" + video.replace("/", "-"), "video": video,
                       "label": OBJECTRON[category], "split": "test" if source_split == "test" else "validation",
                       "bounds": max(boxes)[1], "dataset": "Google Objectron", "source_shard": name}
                yield crop(row, output, source_file=source)
                videos.add(video)
        except (OSError, ValueError) as error:
            print(f"Skipped Objectron shard {name}: {error}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--coco-annotations", type=Path)
    parser.add_argument("--exclude", type=Path, action="append", default=[])
    parser.add_argument("--coco-train", type=int, default=32)
    parser.add_argument("--coco-test", type=int, default=10)
    parser.add_argument("--objectron", action="store_true")
    parser.add_argument("--objectron-train-shards", type=int, default=14)
    parser.add_argument("--objectron-test-shards", type=int, default=5)
    args = parser.parse_args()
    if not args.coco_annotations and not args.objectron:
        parser.error("Choose COCO annotations, Objectron, or both.")
    args.output.mkdir(parents=True, exist_ok=True)
    rows = []
    if args.coco_annotations:
        def download(row):
            try:
                return crop(row, args.output)
            except (OSError, ValueError) as error:
                print(f"Skipped {row['id']}: {error}", flush=True)
                return None

        candidates = list(coco_candidates(args.coco_annotations, set(excluded_coco_ids(args.exclude)),
                                          args.coco_train, args.coco_test))
        with ThreadPoolExecutor(max_workers=12) as executor:
            for index, row in enumerate(executor.map(download, candidates), 1):
                if row:
                    rows.append(row)
                if index % 100 == 0:
                    print(f"Processed {index}/{len(candidates)} COCO photos", flush=True)
    if args.objectron:
        from tensorflow.train import Example

        def download_category(category):
            return [row for split, limit in (("train", args.objectron_train_shards), ("test", args.objectron_test_shards))
                    for row in objectron_rows(category, split, limit, args.output, Example)]

        with ThreadPoolExecutor(max_workers=8) as executor:
            for category, prepared in zip(OBJECTRON, executor.map(download_category, OBJECTRON)):
                rows.extend(prepared)
                print(f"Prepared {len(prepared)} Objectron camera frames for {category}", flush=True)
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("A source photo or video occurs more than once.")
    if {row["split"] for row in rows} != {"test", "validation"}:
        raise ValueError("Training and evaluation photos are both required.")
    (args.output / "samples.json").write_text(json.dumps(rows), encoding="utf-8")
    print(Counter((row["dataset"], row["split"]) for row in rows), flush=True)
    print(f"Prepared {len(rows)} photos across {len({row['label'] for row in rows})} labels.", flush=True)
    for dataset in sorted({row["dataset"] for row in rows}):
        subset = [row for row in rows if row["dataset"] == dataset]
        objectron = dataset == "Google Objectron"
        prepare_browser_subset(args.output, subset, per_class=10 if objectron else 3)
        browser = args.output / "browser"
        (browser / "manifest.json").replace(browser / ("objectron.json" if objectron else "coco.json"))


if __name__ == "__main__":
    main()
