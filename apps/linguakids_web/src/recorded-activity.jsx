import { useState } from "react";
import { uiText, useUiLanguage } from "./i18n";
import { Select } from "./ui";
import { mergeRecordedAttempts } from "./adventure/teacher-progress";

export function RecordedActivity({ attempts }) {
  const language = useUiLanguage();
  const [period, setPeriod] = useState("7");
  const [selected, setSelected] = useState(null);
  const today = new Date();
  const buckets = new Map();
  for (let ago = Number(period) - 1; ago >= 0; ago--) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago);
    buckets.set(day.getTime(), { day, count: 0 });
  }
  for (const attempt of mergeRecordedAttempts(attempts)) {
    if (!attempt.completed_at || attempt.assessment_type === "pending_online_scoring") continue;
    const date = new Date(attempt.completed_at);
    date.setHours(0, 0, 0, 0);
    const bucket = buckets.get(date.getTime());
    if (bucket) bucket.count++;
  }
  const days = [...buckets.values()];
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const max = Math.max(1, ...days.map(day => day.count));
  const formatter = new Intl.DateTimeFormat(language === "fil" ? "fil-PH" : "en-PH", { month: "short", day: "numeric" });
  const activeDay = buckets.get(selected);
  return <section className="panel recorded-activity" aria-label={uiText("Learning activity")}>
    <header className="dashboard-card-header">
      <h3>{uiText("Learning activity")}</h3>
      <Select label="Date range" value={period} onChange={event => { setSelected(null); setPeriod(event.target.value); }}
        values={[["7", "Last 7 days"], ["14", "Last 14 days"]]}/>
    </header>
    <p className="recorded-activity-detail" role="status">{activeDay
      ? uiText("{0} · {1} recorded attempts", [formatter.format(activeDay.day), activeDay.count])
      : uiText("{0} recorded attempts", [total])}</p>
    <div className="recorded-activity-bars">
      {days.map(({ day, count }) => <button type="button" key={day.getTime()} aria-pressed={selected === day.getTime()}
        aria-label={uiText("{0} · {1} recorded attempts", [formatter.format(day), count])}
        title={formatter.format(day) + " · " + count} onClick={() => setSelected(day.getTime())}>
        <span className="recorded-activity-bar" aria-hidden="true" style={{ "--bar-height": `${count / max * 100}%` }}/>
      </button>)}
    </div>
    <div className="recorded-activity-axis" aria-hidden="true"><span>{formatter.format(days[0].day)}</span><span>{formatter.format(days.at(-1).day)}</span></div>
  </section>;
}
