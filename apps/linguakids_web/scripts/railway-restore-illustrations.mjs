import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const assets = [
  [
    "public/assets/Baloo2-Variable.ttf",
    "d47a6852548059b1db49a1319d06d499d546c3fa2237cf9eee9c43c8abb025c2"
  ],
  [
    "public/assets/adventure/short-a-cap-map.webp",
    "e880ed3a033ac34cccc87ada48a268085c584e06b0d1673e643d800a026c8c0a"
  ],
  [
    "public/assets/adventure/storybook-stage-atlas.png",
    "6126fb12d8b59a48806d398172231fec07f45fcdf0bc15c58c502a6205e2d77d"
  ],
  [
    "public/assets/adventure/tropical-storybook-background.png",
    "d4f545791157f6172b09970d65e38125a90b6566a065209bd7de763bc8ba2957"
  ],
  [
    "public/assets/animal-story-atlas.png",
    "9e09dd213a52741d0ccc8e88212fcfb9bc12334d0ad6028c76ab9b05bfacfa7c"
  ],
  [
    "public/assets/landing-reading-garden-v1.webp",
    "495245bac4efcf0616fc10b6dd6942d7d73f4a5311f6a0a5eea7c307974c8f0c"
  ],
  [
    "public/assets/linguakids-character-journey.png",
    "b20e9fbd3cdbd0b25be64f91d801131797c4c98ff1b36ba5b4d1daad8dd63dc1"
  ],
  [
    "public/assets/student-cartoon-friends-v1.png",
    "f54adf1bd290b0c999f0115f8dc00befbd8c740e152c54e73a820c4beaedee4b"
  ]
];
for (const [path, expected] of assets) {
  const actual = createHash('sha256').update(await readFile(path)).digest('hex');
  if (actual !== expected) throw new Error(`Unexpected checksum for ${path}`);
}
console.log(`Verified ${assets.length} release illustrations and font files.`);
