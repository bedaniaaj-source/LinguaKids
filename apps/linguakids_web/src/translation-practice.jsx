import {useCallback, useEffect, useRef, useState} from "react";
import {ListenButton} from "./listen-button";
import {stopSpeech, useSpeechState} from "./speech";
import {Button, Notice, useAction} from "./ui";
import {MedalArt} from "./adventure/StudentRewards";
import {DAILY_SENTENCES, dailyExercises, practiceDay, practiceDayNumber, practiceFeedback} from "./daily-translation";

export function useDailyPractice(repository, token) {
  const [progress, setProgress] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const request = useCallback(async (parameters = {}) => {
    const next = await repository.studentRpc("student_translation_daily", parameters, token);
    if (typeof next?.day !== "string" || !Number.isInteger(next.completed) ||
        next.completed < 0 || next.completed > DAILY_SENTENCES) {
      throw new Error("Could not load translation practice.");
    }
    setProgress(saved => {
      if (saved?.day > next.day || saved?.day === next.day && saved.completed > next.completed) return saved;
      return next;
    });
    setUnavailable(false);
    return next;
  }, [repository, token]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try { await request(); }
    catch { setUnavailable(true); }
  }, [request, token]);

  useEffect(() => {
    if (!token) return;
    void refresh();
    let scheduledDay = practiceDay();
    const interval = window.setInterval(() => {
      const day = practiceDay();
      if (day !== scheduledDay) {
        scheduledDay = day;
        void refresh();
      }
    }, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, token]);

  return {progress, unavailable, refresh, request};
}

function practiceDate(day, language) {
  return new Date(day + "T00:00:00Z").toLocaleDateString(language === "en" ? "en-PH" : "fil-PH", {
    month: "long", day: "numeric", timeZone: "UTC",
  });
}

export function DailyTranslationMedals({progress, language}) {
  if (!progress?.earned_days) return null;
  const english = language === "en";
  return <section className="daily-translation-medals">
    <h3>{english ? "Daily translation badges" : "Mga medalya sa araw-araw na pagsasalin"}</h3>
    <div className="daily-translation-medal">
      <MedalArt/>
      <div>
        <strong>{english ? "Daily Translator" : "Tagasalin ng Araw"}</strong>
        <p>{english ? "Days completed" : "Mga araw na natapos"} · {progress.earned_days}</p>
        <ul aria-label={english ? "Latest badges" : "Pinakabagong medalya"}>
          {progress.recent_days.map(day => <li key={day}><time dateTime={day}>{practiceDate(day, language)}</time></li>)}
        </ul>
      </div>
    </div>
  </section>;
}

function SentencePractice({exercise, language, position, onSave}) {
  const say = (en, fil) => language === "en" ? en : fil;
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState("");
  const [showExample, setShowExample] = useState(false);
  const prompt = useRef(null);
  const speech = useSpeechState();
  const save = useAction();
  const readyToCheck = /\p{L}/u.test(answer);
  const [missingEn, missingFil, changedEn, changedFil] = exercise.hints || [];
  const feedback = {
    complete: [say("✓ Correct! Same meaning.", "✓ Tama! Pareho ang kahulugan."), ""],
    missing: [say("There’s a detail missing.", "May detalyeng kulang."), say(missingEn, missingFil)],
    changed: [say("Try again. The meaning changed.", "Subukan ulit. Nagbago ang kahulugan."), say(changedEn, changedFil)],
    unclear: [say("I’m not sure about this translation.", "Hindi tiyak ang resulta ng pagsuri."),
      say("Try another way to say it, or compare it with the example.",
        "Subukan ang ibang salin o ihambing ang sagot mo sa halimbawa.")],
  };

  useEffect(() => { prompt.current?.focus({preventScroll: true}); }, []);

  const advance = () => save.run(async () => {
    stopSpeech();
    await onSave();
  });

  return <form className="panel translation-practice-form" data-collection-draft="ignore" onSubmit={event => {
    event.preventDefault();
    if (readyToCheck && !save.busy) setResult(practiceFeedback(exercise, answer));
  }}>
    <p className="translation-sentence-number">{say("Sentence", "Pangungusap")} {position} / {DAILY_SENTENCES}</p>
    <blockquote lang="en" tabIndex={-1} ref={prompt}>{exercise.prompt}</blockquote>
    <ListenButton text={exercise.prompt} language="en" reading className="button secondary">
      {say("Listen to the English sentence", "Pakinggan sa Ingles")}
    </ListenButton>
    <label className="field">
      <span>{say("Your Filipino translation", "Ang salin mo sa Filipino")}</span>
      <textarea lang="fil" rows={3} maxLength={300} required value={answer} disabled={save.busy} onChange={event => {
        setAnswer(event.target.value);
        setResult("");
        setShowExample(false);
      }}/>
    </label>
    <div className="translation-practice-actions">
      <Button type="submit" icon="check" disabled={!readyToCheck || save.busy}>
        {say("Check my translation", "Suriin ang salin")}
      </Button>
      {result && <Button type="button" variant="secondary" aria-expanded={showExample} onClick={() => setShowExample(value => !value)}>
        {showExample ? say("Hide example", "Itago ang halimbawa") : say("Show an example translation", "Tingnan ang halimbawang salin")}
      </Button>}
    </div>
    <div role="status" aria-live="polite">
      {result && <div className="translation-practice-feedback" data-result={result}>
        <strong>{feedback[result][0]}</strong>
        {feedback[result][1] && <p>{feedback[result][1]}</p>}
      </div>}
    </div>
    {result && showExample && <div className="translation-practice-example">
      <strong>{say("Example in Filipino", "Halimbawang salin sa Filipino")}</strong>
      <p lang="fil">{exercise.reference}</p>
      {exercise.contextNote && <p>{say(...exercise.contextNote)}</p>}
      <ListenButton text={exercise.reference} language="fil" reading className="button secondary">
        {say("Listen to the example", "Pakinggan ang halimbawa")}
      </ListenButton>
    </div>}
    {(result === "complete" || result && showExample) &&
      <Button type="button" className="daily-translation-next" disabled={save.busy} onClick={advance}>
        {save.busy ? say("Saving…", "Sine-save…") :
          result !== "complete" ? say("I reviewed the example", "Nabasa ko na ang halimbawa") :
          position === DAILY_SENTENCES ? say("Finish today's practice", "Tapusin ang pagsasanay ngayon") :
          say("Next sentence", "Susunod na pangungusap")}
      </Button>}
    {save.error && <Notice error>{say("Progress could not be saved. Tap the same button to retry.", "Hindi na-save ang progreso. Pindutin ulit ang button.")}</Notice>}
    {speech.error && <Notice error>{speech.error}</Notice>}
  </form>;
}

export function TranslationPractice({repository, token, language, onBack}) {
  const session = useDailyPractice(repository, token);
  return <PracticeSession {...session} language={language} onBack={onBack}/>;
}

export function OfflineTranslationPractice({grade, language, onBack}) {
  const day = practiceDay();
  const key = `linguakids.offline-translation.${grade}`;
  const readProgress = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.day === day && Number.isInteger(saved.completed) &&
        saved.completed >= 0 && saved.completed <= DAILY_SENTENCES) return saved.completed;
    } catch {}
    return 0;
  };
  const [completed, setCompleted] = useState(readProgress);

  async function request({p_position}) {
    const next = Math.max(p_position, readProgress());
    localStorage.setItem(key, JSON.stringify({day, completed: next}));
    setCompleted(next);
  }

  const progress = {day, completed, grade_level: grade, exercise_version: 2};
  return <PracticeSession progress={progress} request={request} language={language} onBack={onBack} offline/>;
}

function PracticeSession({progress, unavailable, refresh, request, language, onBack, offline = false}) {
  const say = (en, fil) => language === "en" ? en : fil;
  const done = progress?.completed === DAILY_SENTENCES;
  const dayNumber = practiceDayNumber(progress?.day, progress?.first_day);
  const exerciseVersion = progress?.exercise_version ?? 1;
  const exerciseStart = progress && Object.hasOwn(progress, 'exercise_sequence_start_day')
    ? progress.exercise_sequence_start_day : progress?.sequence_start_day;
  const exercise = progress && !done
    ? dailyExercises(progress.grade_level, progress.day, exerciseStart, exerciseVersion)[progress.completed]
    : null;

  return <section className="translation-practice" aria-label={say("Daily translation practice", "Araw-araw na pagsasanay sa pagsasalin")}>
    <div className="page-intro">
      <p>{offline
        ? say("Practice 10 sentences offline. Your progress here is saved on this device.", "Magsanay ng 10 pangungusap offline. Dito sa device naka-save ang progreso mo.")
        : say("Translate 10 English sentences into Filipino each day.", "Magsalin ng 10 pangungusap mula Ingles papuntang Filipino araw-araw.")}</p>
      <Button type="button" variant="secondary" icon="back" onClick={onBack}>
        {offline ? say("Back to library", "Bumalik sa aklatan") : say("Back to map", "Bumalik sa mapa")}
      </Button>
    </div>
    {!progress && (unavailable ?
      <Notice error>{say("Could not load today's practice.", "Hindi nabuksan ang pagsasanay ngayong araw.")}
        <Button type="button" variant="secondary" onClick={refresh}>{say("Try again", "Subukan ulit")}</Button>
      </Notice> : <p role="status">{say("Opening today's practice…", "Binubuksan ang pagsasanay…")}</p>)}
    {progress && <div className="daily-translation-progress">
      <span>{dayNumber !== null && <>{say("Day", "Araw")} {dayNumber} · </>}<time dateTime={progress.day}>{practiceDate(progress.day, language)}</time> · {say("Grade", "Baitang")} {progress.grade_level}</span>
      <strong>{progress.completed} / {DAILY_SENTENCES} {say("practiced", "natapos")}</strong>
      <progress aria-label={say("Daily translation progress", "Progreso sa pagsasalin ngayong araw")} value={progress.completed} max={DAILY_SENTENCES}/>
    </div>}
    {done && <div className="daily-translation-medal daily-translation-finished" role="status">
      <MedalArt/>
      <div>
        <h3>{offline ? say("Offline practice complete!", "Tapos na ang pagsasanay offline!") :
          say("You've earned today's Daily Translator badge!", "Nakuha mo ang medalya ng Tagasalin ng Araw!")}</h3>
        <p>{say("All 10 sentences are done. Come back tomorrow for a new set.", "Tapos na ang 10 pangungusap. Bumalik bukas para sa panibagong set.")}</p>
        {!offline && <strong>{progress.earned_days} {say(progress.earned_days === 1 ? "day completed" : "days completed", "araw na natapos")}</strong>}
      </div>
    </div>}
    {exercise && <SentencePractice key={[progress.day, progress.grade_level, progress.completed, exerciseVersion, exerciseStart].join(':')}
      exercise={exercise} language={language} position={progress.completed + 1}
      onSave={() => request({p_day: progress.day, p_position: progress.completed + 1,
        ...(exerciseVersion === 2 ? {p_exercise_version: 2} : {})})}/>}
  </section>;
}
