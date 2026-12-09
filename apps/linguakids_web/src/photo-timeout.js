export function withPhotoTimeout(work, milliseconds) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error("Photo search timed out."), {code: "scan_timeout"}));
    }, milliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
