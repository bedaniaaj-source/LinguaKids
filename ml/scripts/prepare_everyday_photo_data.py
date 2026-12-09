"""Prepare traceable household and school objects for the DINOv2 verifier."""

import argparse
import csv
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import unescape
import io
import json
from pathlib import Path
import random
import re
import shutil
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

from .prepare_photo_vocabulary_data import IMAGE_ROOT, crop, select_images
from .prepare_wide_photo_data import lvis_samples

LVIS = {
    "notebook": "notebook", "broom": "broom", "dustpan": "dustpan", "map": "map",
    "glass_(drink_container)": "drinking glass",
    "monitor_(computer_equipment) computer_monitor": "computer monitor",
    "marker": "marker", "bucket": "bucket", "fan": "fan", "printer": "printer",
    "plate": "plate", "soap": "bar of soap", "paper_towel": "paper towel",
    "hairbrush": "hairbrush", "mop": "mop", "key": "key", "wallet": "wallet",
    "bathtowel": "towel", "bath_towel": "towel", "tape_(sticky_cloth_or_paper)": "adhesive tape",
}
OPEN_IMAGES = {
    "Calculator": "calculator", "Bowl": "bowl", "Computer monitor": "computer monitor",
    "Printer": "printer", "Plate": "plate", "Paper towel": "paper towel", "Towel": "towel",
    "Pencil sharpener": "pencil sharpener", "Drinking straw": "drinking straw", "Envelope": "envelope",
    "Washing machine": "washing machine", "Toothbrush": "toothbrush", "Soap dispenser": "soap dispenser",
    "Keyboard": "keyboard", "Computer keyboard": "keyboard", "Laptop": "laptop",
    "Microwave oven": "microwave",
}
COMMONS = {
    "walis tambo": (
        "0191Baliuag, Bulacan Town Proper 10.jpg",
        "0492Poblacion Bulacan Baliuag Proper 33.jpg",
        "2108Foods Fruits Vegetables Cuisine Bulacan 03.jpg",
        "2305Foods Fruits Vegetables Cuisine Bulacan 45.jpg",
        "3038Poblacion Baliuag, Bulacan Town Proper 06.jpg",
        "7616Photos taken during 2020 coronavirus pandemic Baliuag, Bulacan 33.jpg",
        "7921Photos taken during 2020 coronavirus pandemic Baliuag 01.jpg",
        "8577Photos taken 2020 coronavirus pandemic Baliuag, Bulacan 12.jpg",
        "Baguio brooms at Mines View souvenir shops (Baguio City; 12-04-2022).jpg",
        "Brooms (Mines View, Baguio, Benguet)(2018-02-25).jpg",
        "Brooms in Baguio.png",
        "Banaue Philippines Handmade-brooms-01.jpg",
        "Walis Tambo.jpg",
    ),
    "dustpan": (
        "2 dustpans.JPG", "Blue broom and dustpan.jpg", "Dustpan 001.JPG",
        "Dustpan.jpg", "Gfp-plastic-dustpan.jpg", "Handschëpp aus Plastik w2 352.jpg",
        "Little Dustpan - geograph.org.uk - 1045209.jpg", "OXO Dust Brush and Pan.jpg",
        "Shovelilo.jpg", "Sovok NET.jpg", "Stoffer-en-blik.jpg",
    ),
    "notebook": (
        "2 notebooks 120x60x50.jpg", "Baron Fig 2017 (Unsplash).jpg",
        "BIEK 1814 Notebook.jpg", "Brunnen Kompagnon.jpg",
        "\"Zakkichō\" (Notebook) at JNR-cMc42001.jpg", "Notebook with pen, August, 2019.jpg",
        "Cuaderno de notas de 1845 minas de Pachuca Hidalgo 01.jpg", "Red Spiral-Bound Notebook.jpg",
        "Notebooks - Flickr - Lord Biro.jpg", "Notebook - Flickr - elicash.jpg", "Paper notebooks.jpg",
        "Newone - A7 spiral notebook 1 Grand.jpg", "Notebooks-rainbow.jpg",
        "Spiral notebook with subject dividers - Flickr - theilr.jpg", "School notebooks in South Yemen.jpg",
    ),
    "drinking glass": (
        "A Glass Full of Water.jpg", "A glass of water.jpg", "A whirlpool in a glass of water.jpg",
        "AGUA (33456041042).jpg", "Bengali ek glas pani.jpg", "Blue tumbler.jpg",
        "Bubbles in glass of water.jpg", "Clean water (30313108598).jpg",
        "CoCo Ichibanya Drinking water.jpg", "Cold water (1733066814).jpg", "Cup With Water.jpg",
        "Drinkwater.jpg",
    ),
    "ink bottle": (
        "Beijing Ink.png", "Bote de tinta, Madrid, España, 2015.JPG", "Chelpark inks 1.jpg",
        "Carters ink inkwell.JPG", "Europen Ink.jpg", "Filma inkt (roode).JPG",
        "Flacons d'encres 4 couleurs 113 pour imprimantes EPSON ECOTANK ET.jpg",
        "Fountain pen and ink.jpg", "Füllfedertine Tiox Schreibtinte Wien.JPG",
        "Füllhaltertinte Pelikan Geha.jpg", "Green Ink Bottle - 01.jpg", "Ink I have got.jpg",
        "Ink.jpg", "Inkoust.jpg",
    ),
}
USER_AGENT = "LinguaKidsDataset/1.0 (educational object vocabulary research)"
PRIOR_POSITIVES = {"bowl", "calculator", "laptop"}


def reading(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    return data if isinstance(data, list) else data["samples"]


def source_id(image_id):
    return re.sub(r"^(?:lvis-|coco17-)", "", str(image_id))


def with_open_images_url(row):
    return {**row, "dataset": "Open Images V7", "url": f"{IMAGE_ROOT}/{row['split']}/{row['id']}.jpg"}


def open_images_rows(metadata, excluded):
    with (metadata / "class-descriptions.csv").open(encoding="utf-8", newline="") as source:
        labels = {code: OPEN_IMAGES[name] for code, name in csv.reader(source) if name in OPEN_IMAGES}
    for split, count in (("validation", 33), ("test", 12)):
        candidates = select_images(metadata / f"{split}.csv", split, count, labels, 1,
                                   min_area=.016, min_edge=.052, exclude_ids=excluded)
        yield from map(with_open_images_url, candidates)


def commons_rows():
    for label, titles in COMMONS.items():
        fields = {"action": "query", "titles": "|".join("File:" + name for name in titles),
                  "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": "500",
                  "iiextmetadatafilter": "LicenseShortName|Artist", "format": "json"}
        url = "https://commons.wikimedia.org/w/api.php?" + urlencode(fields)
        with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=35) as response:
            pages = {page["title"].removeprefix("File:"): page for page in json.load(response)["query"]["pages"].values()}
        for index, title in enumerate(titles):
            info = pages.get(title, {}).get("imageinfo", [{}])[0]
            metadata = info.get("extmetadata", {})
            license_name = metadata.get("LicenseShortName", {}).get("value", "")
            if license_name not in {"Public domain", "CC0"} and not license_name.startswith(("CC BY ", "CC BY-SA ")):
                continue
            if not info.get("thumburl") or not info.get("descriptionurl"):
                continue
            artist = unescape(re.sub(r"<[^>]+>", "", metadata.get("Artist", {}).get("value", ""))).strip()
            yield {"id": "commons-" + sha256(title.encode()).hexdigest()[:16],
                   "label": label, "split": "test" if index % 4 == 1 else "validation",
                   "dataset": "Wikimedia Commons", "title": title, "source": info["descriptionurl"],
                   "license": license_name, "artist": artist, "url": info["thumburl"],
                   "original": info["url"] if info.get("size", 0) < 12_000_000 else "",
                   "bounds": [0, 0, 1, 1]}


def fetch_crop(row, output):
    if row["dataset"] != "Wikimedia Commons":
        return crop(row, output)
    for url in filter(None, [row["url"], row["original"]]):
        try:
            with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=25) as response:
                image = io.BytesIO(response.read())
            return crop(row, output, source_file=image)
        except (OSError, ValueError):
            continue
    raise OSError("Commons photo was unavailable")


def add_prior_examples(paths, seen, output):
    pool = defaultdict(list)
    extension_labels = set(LVIS.values()) | set(OPEN_IMAGES.values()) | set(COMMONS)
    for manifest in paths:
        for row in reading(manifest):
            key = source_id(row["id"])
            if key in seen or (row["label"] in extension_labels and row["label"] not in PRIOR_POSITIVES):
                continue
            file = manifest.parent / row.get("file", "")
            if not file.is_file():
                continue
            seen.add(key)
            pool[(row["split"], row["label"])].append((row, file))
    rng = random.Random(51831)
    for (split, label), photos in sorted(pool.items()):
        rng.shuffle(photos)
        positive = label in PRIOR_POSITIVES
        limit = (38 if split == "validation" else 12) if positive else (10 if split == "validation" else 4)
        if label == "other":
            limit = 58 if split == "validation" else 20
        for row, file in photos[:limit]:
            destination = output / file.name
            if not destination.exists():
                shutil.copyfile(file, destination)
            default_url = f"{IMAGE_ROOT}/{split}/{row['id']}.jpg" if len(row["id"]) == 16 else ""
            yield {**row, "label": label if positive else "other", "original_label": label,
                   "url": row.get("url") or default_url}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--lvis", type=Path, required=True, help="Official LVIS v1 validation JSON or ZIP.")
    parser.add_argument("--open-images", type=Path, required=True, help="Directory of class descriptions and box CSV files.")
    parser.add_argument("--prior", type=Path, required=True, action="append", help="Existing RGB-crop manifest.")
    args = parser.parse_args()
    output = args.output
    output.mkdir(parents=True, exist_ok=True)
    old = {source_id(row["id"]) for manifest in args.prior for row in reading(manifest)}
    annotations = args.lvis
    if annotations.suffix == ".zip":
        annotations = output / "lvis_v1_val.json"
        if not annotations.exists():
            with ZipFile(args.lvis) as archive, archive.open("lvis_v1_val.json") as source, annotations.open("wb") as target:
                shutil.copyfileobj(source, target)
    candidates = [*lvis_samples(annotations, {int(key) for key in old if key.isascii() and key.isdecimal()},
                                categories=LVIS, min_area=.008, limit=35),
                  *open_images_rows(args.open_images, old)]
    try:
        candidates.extend(commons_rows())
    except (OSError, ValueError) as error:
        print(f"Commons query unavailable: {error}", flush=True)
    used = set()
    selected = []
    for row in candidates:
        key = source_id(row["id"])
        if key not in used:
            used.add(key)
            selected.append(row)

    def download(row):
        try:
            return fetch_crop(row, output)
        except (OSError, ValueError) as error:
            print(f"Skipped {row['id']}: {error}", flush=True)
            return None

    with ThreadPoolExecutor(max_workers=8) as executor:
        photos = [row for row in executor.map(download, selected) if row]
    positives = Counter((row["label"], row["split"]) for row in photos)
    supported = {label for label, _ in positives
                 if positives[label, "validation"] >= 5 and positives[label, "test"] >= 2}
    photos = [row for row in photos if row["label"] in supported]
    photos.extend(add_prior_examples(args.prior, used, output))
    (output / "samples.json").write_text(json.dumps(photos, ensure_ascii=False, indent=2), encoding="utf-8")
    print(dict(Counter(row["dataset"] for row in photos)), flush=True)
    for label in sorted(supported | {"other"}):
        print(label, dict(Counter(row["split"] for row in photos if row["label"] == label)), flush=True)


if __name__ == "__main__":
    main()
