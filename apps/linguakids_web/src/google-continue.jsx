import {useRef, useState} from "react";
import {uiText} from "./i18n";

export function GoogleContinue({repository, action, role}) {
  const activeRequest = useRef(null);
  const [waiting, setWaiting] = useState(false);
  return <div className="google-auth-option">
    <div className="google-auth-divider" aria-hidden="true">{uiText("or")}</div>
    <button type="button" className="google-continue" disabled={action.busy} onClick={() => action.run(async () => {
      const request = new AbortController();
      activeRequest.current = request;
      setWaiting(true);
      try {
        await repository.signInWithGoogle(request.signal, role);
      } finally {
        activeRequest.current = null;
        setWaiting(false);
      }
    })}>
      <img src="/assets/google-sign-in-mark.png" alt="" width="18" height="18" />
      {uiText(waiting ? "Opening Google…" : "Continue with Google")}
    </button>
    <small>{uiText("Use the same email address you registered with.")}</small>
    {waiting && <button type="button" className="text-button" onClick={() => activeRequest.current?.abort()}>
      {uiText("Cancel Google sign-in")}
    </button>}
  </div>;
}
