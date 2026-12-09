const popupKey = "linguakids.google.popup";
const channelName = id => `linguakids.google.${id}`;

export function relayGooglePopup() {
  const callback = new URL(window.location.href);
  if (callback.searchParams.get("auth") !== "google" || typeof BroadcastChannel !== "function") return false;
  const id = sessionStorage.getItem(popupKey);
  if (!id) return false;

  sessionStorage.removeItem(popupKey);
  const channel = new BroadcastChannel(channelName(id));
  const fragment = new URLSearchParams(callback.hash.slice(1));
  channel.postMessage({
    code: callback.searchParams.get("code"),
    failed: Boolean(callback.searchParams.get("error") || fragment.get("error")),
  });
  channel.close();
  window.close();
  return true;
}

export function openGooglePopup(redirect) {
  // Use the browser's main tab on phones and when the approved callback points to another origin.
  if (redirect.origin !== window.location.origin || !window.matchMedia?.("(min-width: 761px) and (pointer: fine)").matches ||
      !window.crypto?.randomUUID || typeof BroadcastChannel !== "function") return null;

  const popup = window.open("about:blank", "_blank", "popup,width=500,height=680");
  if (!popup) return null;
  try {
    const id = crypto.randomUUID();
    popup.sessionStorage.setItem(popupKey, id);
    popup.opener = null;
    popup.document.title = "Continue with Google";
    popup.document.body.textContent = "Opening Google…";
    const channel = new BroadcastChannel(channelName(id));

    return {
      async complete(url, signal) {
        if (signal?.aborted) return null;
        let timeout;
        let cancel;
        try {
          return await new Promise((resolve, reject) => {
            cancel = () => resolve(null);
            signal?.addEventListener("abort", cancel, {once: true});
            timeout = window.setTimeout(() => reject(new Error("Google sign-in timed out. Please try again.")), 180_000);
            channel.onmessage = event => resolve(event.data);
            popup.location.replace(url);
          });
        } finally {
          window.clearTimeout(timeout);
          signal?.removeEventListener("abort", cancel);
        }
      },
      close() {
        channel.close();
        popup.close();
      },
    };
  } catch {
    popup.close();
    return null;
  }
}
