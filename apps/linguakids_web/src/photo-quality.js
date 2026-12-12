function luminance(data, offset) {
  return .2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2];
}

export function photoQuality({data, width, height}) {
  const histogram = new Uint32Array(256);
  let pixels = 0;
  let detail = 0;
  let edges = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] < 250) continue;
      const value = luminance(data, offset);
      histogram[Math.round(value)]++;
      pixels++;
      if (x && data[offset - 1] >= 250) {
        detail += Math.abs(value - luminance(data, offset - 4));
        edges++;
      }
      if (y && data[offset - width * 4 + 3] >= 250) {
        detail += Math.abs(value - luminance(data, offset - width * 4));
        edges++;
      }
    }
  }
  const percentile = fraction => {
    let count = 0;
    for (let value = 0; value < histogram.length; value++) {
      count += histogram[value];
      if (count >= pixels * fraction) return value;
    }
    return 255;
  };
  const mid = percentile(.5);
  const high = percentile(.9);
  const spread = high - percentile(.1);
  const retake = pixels > 0 && (spread < 14 || detail / Math.max(1, edges) < 1.25);
  // A bounded gamma curve lifts shadows while keeping white details and geometry.
  const gamma = !retake && spread >= 20 && mid < 86 && high < 160 ? .71 : 1;
  return {gamma, retake};
}

export async function prepareScanPhoto(blob, target) {
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    const isFocused = Number.isFinite(target?.x) && Number.isFinite(target?.y);
    const area = isFocused ? .62 : 1;
    const start = point => Math.max(0, Math.min(1 - area, point / 100 - area / 2));
    const scale = 128 / Math.max(image.width, image.height);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", {willReadFrequently: true});
    context.drawImage(image, isFocused ? start(target.x) * image.width : 0,
      isFocused ? start(target.y) * image.height : 0, image.width * area, image.height * area,
      0, 0, canvas.width, canvas.height);
    const {gamma, retake} = photoQuality(context.getImageData(0, 0, canvas.width, canvas.height));
    if (gamma === 1) return {blob, retake};

    const outputScale = Math.min(1, 1280 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * outputScale));
    canvas.height = Math.max(1, Math.round(image.height * outputScale));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const curve = Uint8ClampedArray.from({length: 256}, (_, i) => 255 * (i / 255) ** gamma);
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      pixels.data[offset] = curve[pixels.data[offset]];
      pixels.data[offset + 1] = curve[pixels.data[offset + 1]];
      pixels.data[offset + 2] = curve[pixels.data[offset + 2]];
    }
    context.putImageData(pixels, 0, 0);
    const enhanced = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    return {blob: enhanced ?? blob, retake};
  } finally {
    image.close();
  }
}
