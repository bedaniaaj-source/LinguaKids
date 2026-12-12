"""Download traceable camera crops for four school and household objects."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import random
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

from .prepare_camera_10k import read_samples, write_manifest
from .prepare_everyday_photo_data import USER_AGENT, fetch_crop
from .train_camera_10k import photo_id


CATEGORIES = {
    "eraser": "Erasers",
    "pencil": "Lead pencils",
    "ladle": "Ladles",
    "twig broom": "Walis Tingting",
}
LVIS_TARGETS = {"eraser", "pencil", "ladle"}
# The ordinary broom and common lookalikes provide examples the specialist should decline.
LVIS_NEGATIVES = {"broom", "pen", "spoon", "notebook", "paintbrush", "mop", "ruler", "dustpan"}
# COCO's IDs 4, 5, 7, and 8 are the attribution or public-domain licenses.
COCO_LICENSES = {4: "CC BY 2.0", 5: "CC BY-SA 2.0", 7: "No known copyright restrictions", 8: "US Government work"}
REUSABLE = {"Public domain", "CC0"}


def read_lvis(path, categories):
    if path.suffix != ".zip":
        return json.loads(path.read_text(encoding="utf-8"))

    # LVIS v1 image records and polygon annotations have no nested JSON objects.
    # Filter the zipped metadata in blocks so the original corpus fits on the school computer.
    index = path.with_suffix(".school-index.json")
    if index.exists():
        return json.loads(index.read_text(encoding="utf-8"))
    categories = [row for row in categories if row["name"] in LVIS_TARGETS | LVIS_NEGATIVES]
    category_ids = {row["id"] for row in categories}
    category_field = re.compile(rb'"category_id"\s*:\s*(\d+)')
    flat_record = re.compile(rb"\{[^{}]*\}")
    annotations, images = [], []
    with ZipFile(path) as archive, archive.open("lvis_v1_train.json") as source:
        remaining = b""
        for block in iter(lambda: source.read(4 * 1024 * 1024), b""):
            data = remaining + block
            end = data.rfind(b"}") + 1
            remaining = data[end:]
            for record in flat_record.finditer(data, 0, end):
                payload = record.group()
                category = category_field.search(payload)
                if category and int(category[1]) in category_ids:
                    annotation = json.loads(payload)
                    annotations.append({key: annotation[key] for key in ("image_id", "category_id", "bbox")})
                elif b'"coco_url"' in payload and b'"height"' in payload:
                    images.append(json.loads(payload))
    image_ids = {row["image_id"] for row in annotations}
    images = [row for row in images if row["id"] in image_ids]
    if image_ids != {row["id"] for row in images}:
        raise ValueError("The LVIS training archive is missing metadata for selected photos.")
    data = {"categories": categories, "annotations": annotations, "images": images}
    write_manifest(index, data)
    return data


def lvis_rows(path, split, excluded, *, categories=()):
    if path is None:
        return
    data = read_lvis(path, categories)
    names = {row["id"]: row["name"] for row in data["categories"]}
    images = {row["id"]: row for row in data["images"]}
    groups = defaultdict(dict)
    for box in data["annotations"]:
        name = names[box["category_id"]]
        if name not in LVIS_TARGETS | LVIS_NEGATIVES:
            continue
        image = images[box["image_id"]]
        if f"coco-{image['id']}" in excluded or image.get("license") not in COCO_LICENSES:
            continue
        x, y, width, height = box["bbox"]
        image_width, image_height = image["width"], image["height"]
        area = width * height / (image_width * image_height)
        if area < .003 or min(width, height) < 9:
            continue
        old = groups[name].get(image["id"])
        if old is None or area > old[0]:
            groups[name][image["id"]] = (area, [x / image_width, y / image_height,
                (x + width) / image_width, (y + height) / image_height])

    rng = random.Random(19741)
    used = set()
    for name in sorted(groups, key=lambda label: (label not in LVIS_TARGETS, len(groups[label]), label)):
        ids = sorted(groups[name].keys() - used)
        rng.shuffle(ids)
        for image_id in ids[:240 if name in LVIS_TARGETS else 55]:
            used.add(image_id)
            image = images[image_id]
            source = image["coco_url"]
            source_path = source.split("images.cocodataset.org/", 1)[-1]
            yield {
                "id": f"lvis-{image_id}", "split": split, "label": name if name in LVIS_TARGETS else "other",
                "original_label": name, "bounds": groups[name][image_id][1],
                "url": f"https://s3.amazonaws.com/images.cocodataset.org/{source_path}",
                "dataset": "LVIS v1 / COCO", "source": image.get("flickr_url") or source,
                "license": COCO_LICENSES[image["license"]],
            }


def commons_rows():
    for label, category in CATEGORIES.items():
        params = {
            "action": "query", "generator": "categorymembers", "gcmtitle": "Category:" + category,
            "gcmtype": "file", "gcmlimit": "50", "prop": "imageinfo", "iiprop": "url|extmetadata|size|mime",
            "iiurlwidth": "440", "iiextmetadatafilter": "LicenseShortName|Artist", "format": "json",
        }
        request = Request("https://commons.wikimedia.org/w/api.php?" + urlencode(params),
                          headers={"User-Agent": USER_AGENT})
        with urlopen(request, timeout=25) as response:
            pages = json.load(response).get("query", {}).get("pages", {})
        if label == "twig broom":
            extra = {key: value for key, value in params.items() if not key.startswith("gcm") and key != "generator"}
            extra["titles"] = "File:Coconut stick broom d.jpg|File:Coconut stick broom f.jpg"
            request = Request("https://commons.wikimedia.org/w/api.php?" + urlencode(extra),
                              headers={"User-Agent": USER_AGENT})
            with urlopen(request, timeout=25) as response:
                pages.update(json.load(response).get("query", {}).get("pages", {}))
        for page in sorted(pages.values(), key=lambda value: value["title"]):
            info = page.get("imageinfo", [{}])[0]
            metadata = info.get("extmetadata", {})
            license_name = metadata.get("LicenseShortName", {}).get("value", "")
            if license_name not in REUSABLE and not license_name.startswith(("CC BY ", "CC BY-SA ")):
                continue
            if not info.get("thumburl") or info.get("mime") not in {"image/jpeg", "image/png", "image/webp"}:
                continue
            title = page["title"].removeprefix("File:")
            group = re.sub(r"[\s_-]+\d{1,3}(?=\.[^.]+$)", "", title.casefold()).rsplit(".", 1)[0]
            if title.startswith("Coconut stick broom "):
                group = "coconut stick broom photos by fotokannan"
            yield {
                "id": "commons-" + sha256(title.encode()).hexdigest()[:16], "label": label,
                "split": "train", "source_group": group, "title": title, "dataset": "Wikimedia Commons",
                "license": license_name, "artist": metadata.get("Artist", {}).get("value", ""),
                "source": info["descriptionurl"], "url": info["thumburl"],
                "original": info["url"] if info.get("size", 0) < 12_000_000 else "", "bounds": [0, 0, 1, 1],
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--validation-lvis", required=True, type=Path)
    parser.add_argument("--training-lvis", type=Path)
    parser.add_argument("--exclude", action="append", type=Path, default=[])
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    excluded = {photo_id(row) for manifest in args.exclude for row in read_samples(manifest)}
    validation = list(lvis_rows(args.validation_lvis, "test", excluded))
    excluded.update(photo_id(row) for row in validation)
    categories = read_lvis(args.validation_lvis, ())["categories"]
    train = list(lvis_rows(args.training_lvis, "train", excluded, categories=categories))
    rows = [*validation, *train, *(row for row in commons_rows() if photo_id(row) not in excluded)]
    by_photo = defaultdict(list)
    for row in rows:
        by_photo[photo_id(row)].append(row)
    rows = [matches[0] for matches in by_photo.values() if len({row["label"] for row in matches}) == 1]
    print(f"Selected {len(rows)} public photos", flush=True)

    def prepare(row):
        try:
            return fetch_crop(row, args.output)
        except (OSError, ValueError) as error:
            print(f"{row['id']}: {type(error).__name__}", flush=True)
            return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        ready = [row for row in pool.map(prepare, rows) if row]
    write_manifest(args.output / "samples.json", ready)
    print(dict(Counter((row["split"], row["label"]) for row in ready)), flush=True)


if __name__ == "__main__":
    main()
