import {expect, it} from "vitest";
import {photoQuality} from "./photo-quality";

function sample(first, second) {
  const width = 32;
  const height = 24;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const tone = (i % width < width / 2) ? first : second;
    data.set([tone, tone, tone, 255], i * 4);
  }
  return {data, width, height};
}

it("lifts low light when a photo still contains visible detail", () => {
  expect(photoQuality(sample(27, 120))).toEqual({gamma: .71, retake: false});
});

it("preserves bright images and suggests a retake for a nearly flat frame", () => {
  expect(photoQuality(sample(90, 220))).toEqual({gamma: 1, retake: false});
  expect(photoQuality(sample(26, 30))).toEqual({gamma: 1, retake: true});
});
