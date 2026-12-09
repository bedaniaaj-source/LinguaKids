import { useState } from "react";
import { uiText } from "./i18n";
import { Icon } from "./ui";
import { speak, useSpeechState } from "./speech";

export function ListenButton({ text, language = "en", slow = false, reading = false, children, className = "button ghost", disabled = false, onPlay, ...props }) {
  const speech = useSpeechState();
  const [requested, setRequested] = useState(false);
  const loading = requested && speech.status === "loading";

  async function listen() {
    if (onPlay) return onPlay();
    setRequested(true);
    try {
      if (reading) await speak(text, language, slow, true);
      else await speak(text, language, slow);
    } finally {
      setRequested(false);
    }
  }
  return (
    <button
      type="button"
      className={className}
      {...props}
      disabled={disabled || !text}
      aria-busy={loading}
      title={loading ? uiText("Preparing audio…") : props.title}
      onClick={listen}
    >
      <Icon name="volume" />
      {children || uiText("Listen")}
      {loading && <span className="spinner listen-spinner" aria-hidden="true" />}
    </button>
  );
}

export function ReadingAudioButtons({english, filipino, language = "en", compact = false}) {
  const en = language === "en";
  const original = en ? "Listen to the original" : "Pakinggan ang orihinal";
  const translation = english ? (en ? "Listen to the translation" : "Pakinggan ang salin") : (en ? "Listen in Filipino" : "Pakinggan sa Filipino");
  return <div className="reading-audio-buttons" role="group" aria-label={en ? "Reading audio" : "Audio sa pagbabasa"}>
    {english && <ListenButton text={english} language="en" reading className="button secondary" aria-label={original}>
      {compact ? (en ? "English audio" : "Audio sa Ingles") : original}
    </ListenButton>}
    {filipino && <ListenButton text={filipino} language="fil" reading className="button secondary" aria-label={translation}>
      {compact ? (en ? "Filipino audio" : "Audio sa Filipino") : translation}
    </ListenButton>}
  </div>;
}
