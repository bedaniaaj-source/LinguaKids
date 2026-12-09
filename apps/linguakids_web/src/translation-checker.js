
import model from "./translation-checker-model.json";

function words(text) {
  return text.normalize("NFKC").toLowerCase().replaceAll("’", "'")
    .replace(/'y(?![\p{L}\p{N}])/gu, " ay").match(/[\p{L}\p{N}]+/gu) || [];
}

export function normalizeTranslation(text) {
  return words(text).join(' ');
}

export function translationExercise(grade) {
  return Object.hasOwn(model.exercises, grade) ? model.exercises[grade] : model.exercises[1];
}

export function dailyTranslationModel(prompt) {
  return Object.hasOwn(model.daily, prompt) ? model.daily[prompt] : undefined;
}

export function checkTranslation(exercise, answer) {
  const tokens = words(answer);
  if (!tokens.length || tokens.length > 32 || tokens.some(token => !exercise.terms.includes(token))) {
    return "unclear";
  }
  const features = new Map(tokens.map(token => ["w:" + token, 1]));
  for (let index = 1; index < tokens.length; index++) {
    features.set("b:" + tokens[index - 1] + " " + tokens[index], 0.7);
  }
  for (let index = 2; index < tokens.length; index++) {
    features.set("t:" + tokens.slice(index - 2, index + 1).join(" "), 0.75);
  }
  const knownPairs = tokens.slice(1).filter((token, index) =>
    Object.hasOwn(exercise.weights, "b:" + tokens[index] + " " + token)).length;
  // A close bag of words can still reverse who did what.
  if (tokens.length > 2 && knownPairs / (tokens.length - 1) < 0.65) return "unclear";
  const scores = [...exercise.intercepts];
  for (const [feature, value] of features) {
    exercise.weights[feature]?.forEach((weight, index) => { scores[index] += value * weight; });
  }
  const ranked = scores.map((score, index) => [score, index]).sort((left, right) => right[0] - left[0]);
  const [best, next] = ranked;
  const probability = 1 / ranked.reduce((total, [score]) => total + Math.exp(score - best[0]), 0);
  if (probability < 0.70 || best[0] - next[0] < 0.9) return "unclear";
  return model.labels[best[1]];
}
