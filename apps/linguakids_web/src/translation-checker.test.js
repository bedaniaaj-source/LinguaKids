
import {describe, expect, it} from "vitest";
import {checkTranslation, translationExercise} from "./translation-checker";

const heldOut = [
  [1, "Makikita sa ilalim ng mesa ang mapa.", "Sa lamesa ang mapa.", "Nasa ibabaw ng lamesa ang mapa."],
  [2, "Mayroong dalawang lapis sa supot.", "Mayroong lapis sa supot.", "Mayroong tatlong lapis sa bag."],
  [3, "Ang nasabing kahon ay hindi binuksan ni Mia.", "Ang kahon ay hindi binuksan.", "Si Mia ang nagbukas ng kahon."],
  [4, "Ang mga bata ay nagbabasa bago maglaro.", "Ang mga mag-aaral ay nagbabasa.", "Bago magbasa, naglalaro ang mga bata."],
  [5, "Dahil may bitak ang lalagyan, inilipat ng grupo ang mga punla.", "Inilipat ng grupo ang mga punla dahil sa lalagyan.", "Dahil nabiyak ang lalagyan, iniwan ng pangkat ang mga punla."],
  [6, "Kahit huminto na ang ulan, madulas pa rin ang landas.", "Madulas pa rin ang daan.", "Tumila na ang ulan pero tuyo na ang daan."],
];

describe("offline translation practice model", () => {
  it.each(heldOut)("recognizes the example translation and flags a changed meaning for grade %i", (grade, complete, missing, changed) => {
    const exercise = translationExercise(grade);
    expect(checkTranslation(exercise, complete)).toBe("complete");
    expect(checkTranslation(exercise, missing)).toBe("missing");
    expect(checkTranslation(exercise, changed)).toBe("changed");
  });

  it("withholds confident feedback when an answer is unfamiliar or in the wrong language", () => {
    const exercise = translationExercise(1);
    expect(checkTranslation(exercise, "The map is under the table.")).toBe("unclear");
    expect(checkTranslation(exercise, "Nilanghap ng agila ang samyo.")).toBe("unclear");
    expect(checkTranslation(exercise, "   … ")).toBe("unclear");
    expect(checkTranslation(translationExercise(3), "Si Mia, hindi niya binuksan ang kahon.")).toBe("unclear");
    expect(checkTranslation(exercise, "Nasa ilalim ng mesa ang mapa at ang pusa.")).toBe("unclear");
  });

  it("does not approve reversed roles or causes", () => {
    expect(checkTranslation(translationExercise(1), "Ang mesa ay nasa ilalim ng mapa.")).not.toBe("complete");
    expect(checkTranslation(translationExercise(3), "Hindi nagbukas ang kahon si Mia.")).not.toBe("complete");
    expect(checkTranslation(translationExercise(5), "Dahil inilipat ang mga punla, nabiyak ang lalagyan.")).not.toBe("complete");
  });
});
