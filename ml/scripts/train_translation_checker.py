
"""Fit translation-feedback models and export them for browser inference.

The authored examples are development data. The model's output is practice
feedback, not a score. No learner records are used in this script.
"""
import json
from pathlib import Path
import re
import unicodedata

from sklearn.feature_extraction import DictVectorizer
from sklearn.linear_model import LogisticRegression

ROOT = Path(__file__).resolve().parents[2]
LABELS = ("complete", "missing", "changed")
TOKEN = re.compile(r"[^\W_]+", re.UNICODE)


def words(text):
    clean = unicodedata.normalize("NFKC", text).lower().replace("’", "'")
    return TOKEN.findall(re.sub(r"'y\b", " ay", clean))


def features(tokens):
    features = {"w:" + token: 1 for token in tokens}
    features.update({"b:" + left + " " + right: 0.7 for left, right in zip(tokens, tokens[1:])})
    features.update({"t:" + " ".join(tokens[index:index + 3]): 0.75
                     for index in range(len(tokens) - 2)})
    return features


def train(exercise):
    samples, labels = [], []
    for label in LABELS:
        for answer in exercise[label]:
            samples.append(words(answer))
            labels.append(label)
    if len({tuple(tokens) for tokens in samples}) != len(samples):
        raise ValueError(f"Duplicate normalized answer in {exercise['prompt']}")
    vocabulary = DictVectorizer()
    classifier = LogisticRegression(C=12, max_iter=800, class_weight="balanced", random_state=42)
    classifier.fit(vocabulary.fit_transform([features(tokens) for tokens in samples]), labels)
    return {
        "prompt": exercise["prompt"],
        "reference": exercise["complete"][0],
        "approved": exercise["complete"],
        "hints": exercise["hints"],
        "terms": sorted({token for sample in samples for token in sample}),
        "intercepts": [round(value, 7) for value in classifier.intercept_],
        "weights": {
            name: [round(value, 7) for value in column]
            for name, column in zip(vocabulary.feature_names_, classifier.coef_.T)
        },
    }


def main():
    source = json.loads((ROOT / "ml/data/translation-checker-pilot.json").read_text(encoding="utf-8"))
    web = ROOT / "apps/linguakids_web/src"
    bank = json.loads((web / "translation-practice-bank.json").read_text(encoding="utf-8"))
    approved = {prompt: answers for exercises in bank.values() for prompt, *answers in exercises}
    daily = {
        prompt: {"prompt": prompt, "complete": approved[prompt], **exercise}
        for prompt, exercise in source.pop("daily").items()
    }
    model = {
        "version": "translation-checker-v2",
        "labels": sorted(LABELS),
        "exercises": {grade: train(exercise) for grade, exercise in source.items()},
        "daily": {prompt: train(exercise) for prompt, exercise in daily.items()},
    }
    output = web / "translation-checker-model.json"
    output.write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    exercises = [*source.values(), *daily.values()]
    count = sum(len(exercise[label]) for exercise in exercises for label in LABELS)
    print(f"Fitted {len(exercises)} exercises on {count} authored examples.")


if __name__ == "__main__":
    main()
