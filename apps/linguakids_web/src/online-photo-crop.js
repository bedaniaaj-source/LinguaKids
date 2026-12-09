export async function onlinePhotoCrop(blob, target = {x: 50, y: 50}) {
  const image = await createImageBitmap(blob);
  const {width, height} = image;
  try {
    const cropWidth = Math.max(1, Math.round(width * .68));
    const cropHeight = Math.max(1, Math.round(height * .76));
    const left = Math.max(0, Math.min(width - cropWidth, Math.round(width * target.x / 100 - cropWidth / 2)));
    const top = Math.max(0, Math.min(height - cropHeight, Math.round(height * target.y / 100 - cropHeight / 2)));
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 512 / Math.max(cropWidth, cropHeight));
    canvas.width = Math.max(1, Math.round(cropWidth * scale));
    canvas.height = Math.max(1, Math.round(cropHeight * scale));
    canvas.getContext("2d").drawImage(image, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    const crop = canvas.toDataURL("image/jpeg", .82).split(",")[1];
    if (!crop) throw new Error("Could not prepare the photo crop.");
    const box = {
      left: 100 * left / width, top: 100 * top / height,
      width: 100 * cropWidth / width, height: 100 * cropHeight / height,
    };
    return {crop, box, width, height};
  } finally {
    image.close();
  }
}
