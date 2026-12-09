import {ModelEvidence} from './backup-transfer';
import { uiText, useUiLanguage } from "./i18n";
import { stopSpeech, useSpeechState } from "./speech";
import { ListenButton } from "./listen-button";
import {ObjectTranslator} from "./object-translator";
import {photoObjectName} from "./object-vocabulary";
import { useEffect, useId, useState } from "react";
import { useApp } from "./context";
import { dateText, download } from "./domain";
import { classroomSentences } from "./classroom-materials";
import {
  Badge,
  Button,
  Empty,
  Field,
  Icon,
  Loading,
  Modal,
  Notice,
  Select,
  Stats,
  useAction,
} from "./ui";

const TRANSLATION_LIMIT = 300;

export function Translator({ student = false, initialText = "", initialSource = "en" }) {
  const interfaceLanguage = useUiLanguage();
  const { repository, child, data, user } = useApp(),
    action = useAction();
  const [text, setText] = useState(initialText),
    [source, setSource] = useState(initialSource),
    [result, setResult] = useState(""),
    [save, setSave] = useState(false),
    [history, setHistory] = useState(null);
  const [mode, setMode] = useState("text");
  const modeId = useId();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [objectWord, setObjectWord] = useState(null);
  const busy = action.busy || photoBusy;
  const target = source === "en" ? "fil" : "en";
  const label = (english, filipino) => interfaceLanguage === "fil" ? filipino : english;
  const speech = useSpeechState();
  const sampleGrade = user?.grade_levels?.[0] || 1;
  const canUsePhotoVocabulary = !student && user?.role === "educator";

  function useObjectWord(word, language) {
    stopSpeech();
    action.setError("");
    const from = language === "en" ? "fil" : "en";
    setObjectWord(word);
    setSource(from);
    setText(photoObjectName(word, from));
    setResult(photoObjectName(word, language));
  }

  function clearPhotoWord() {
    if (!objectWord) return;
    setObjectWord(null);
    setText("");
    setResult("");
  }

  async function translate(e) {
    e.preventDefault();
    if (busy || !text.trim()) return;
    if (objectWord) {
      useObjectWord(objectWord, target);
      return;
    }
    stopSpeech();
    await action.run(async () => {
      setResult("");
      const value = await repository.api(
        student ? "/v1/student-translation" : "/v1/translation",
        {
          text: text.trim(),
          source_language: source,
          target_language: source === "en" ? "fil" : "en",
          ...(!student
            ? { save_history: save }
            : { student_token: child.token }),
        },
        { student },
      );
      setResult(value.translation);
    });
  }
  return (
    <div className="translator-workspace">
      <div className="page-intro translator-intro">
        <h2>{uiText("English ↔ Filipino")}</h2>
        {!student && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              action.run(async () =>
                setHistory(await repository.api("/v1/ai/history")),
              )
            }
          >{uiText("My history")}</Button>
        )}
      </div>
      {canUsePhotoVocabulary && <div className="translator-tools">
        <div className="translator-modes" role="group" aria-label={label("Translation mode", "Paraan ng pagsasalin")}>
          <Button type="button" variant="secondary" icon="letters" aria-pressed={mode === "text"}
            aria-controls={modeId + "-text"} disabled={busy && mode !== "text"}
            onClick={() => { stopSpeech(); setMode("text"); }}>
            {label("Text", "Teksto")}
          </Button>
          <Button type="button" variant="secondary" icon="camera" aria-pressed={mode === "photo"}
            aria-controls={modeId + "-photo"} disabled={busy && mode !== "photo"}
            onClick={() => { stopSpeech(); setMode("photo"); }}>
            {label("Camera & photos", "Camera at larawan")}
          </Button>
        </div>
      </div>}
      {canUsePhotoVocabulary && <div id={modeId + "-photo"} hidden={mode !== "photo"}>
        <ObjectTranslator language={interfaceLanguage} target={target} selected={objectWord?.en}
          grade={sampleGrade}
          onlineCheck={repository.config?.CLOUD_VISION_AVAILABLE
            ? (crop, signal) => repository.api("/v1/ai/object-vision", {crop}, {signal})
            : null}
          disabled={action.busy} onUse={useObjectWord} onReset={clearPhotoWord} onBusyChange={setPhotoBusy}/>
        {speech.error && <Notice error>{uiText(speech.error)}</Notice>}
      </div>}
      <form id={modeId + "-text"} hidden={mode !== "text"} className="translator panel" data-collection-draft="ignore" onSubmit={translate}>
        <div className="translator-languages">
          <strong>{source === "en" ? uiText("English") : uiText("Filipino")}</strong>
          <button
            type="button"
            className="icon-button"
            aria-label={uiText("Swap languages")}
            disabled={busy}
            onClick={() => {
              if (objectWord) useObjectWord(objectWord, source);
              else {
                stopSpeech();
                setSource(target);
                setResult("");
              }
            }}
          >
            <Icon name="translate" />
          </button>
          <strong>{source === "en" ? uiText("Filipino") : uiText("English")}</strong>
        </div>
        <div className="translator-columns">
          <div className="translator-compose">
            <textarea
              required
              maxLength={TRANSLATION_LIMIT}
              lang={source === "fil" ? "tl" : "en"}
              rows={3}
              aria-label={uiText("Text to translate")}
              placeholder={student ? (source === "en" ? "Halimbawa: The cat has a red cap." : "Halimbawa: May pulang sumbrero ang pusa.") : uiText("Type a short sentence…")}
              value={text}
              disabled={busy}
              onChange={(e) => {
                if (result) stopSpeech();
                setText(e.target.value);
                setResult("");
                setObjectWord(null);
              }}
            />
            <div className="translator-submit">
              <small>{text.length}/{TRANSLATION_LIMIT}</small>
              <Button type="submit" disabled={busy || !text.trim()}>
                {action.busy ? uiText("Translating…") : student && interfaceLanguage === "fil" ? "Isalin" : uiText("Translate")}
                <Icon name="arrow" />
              </Button>
            </div>
          </div>
          <div className="translation-output" lang={target === "fil" ? "tl" : "en"} aria-live="polite">
            <strong lang={interfaceLanguage}>{label("Translation", "Salin")}</strong>
            <div>{result || <span>{uiText("Your translation will appear here.")}</span>}</div>
          </div>
        </div>
        {!student && <div className="translator-bottom">
          {!student && !text && (
            <Button type="button" variant="secondary" disabled={action.busy} onClick={() => {
              setText(classroomSentences[sampleGrade][source]);
              setResult("");
            }}>{uiText("Try a Grade ")}{sampleGrade}{uiText(" sentence")}</Button>
          )}
          {!student && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => setSave(e.target.checked)}
              />{uiText("Save my private history")}</label>
          )}
        </div>}
        {result && (
          <div className="actions">
            {student && <ListenButton text={text.trim()} language={source} reading disabled={busy}>
              {label("Listen to the original", "Pakinggan ang orihinal")}
            </ListenButton>}
            <ListenButton text={result} language={source === "en" ? "fil" : "en"} reading={student} disabled={busy}>
              {student ? label("Listen to the translation", "Pakinggan ang salin") : uiText("Listen")}
            </ListenButton>
            <Button
              variant="ghost"
              type="button"
              onClick={() =>
                action.run(() => navigator.clipboard.writeText(result))
              }
            >{uiText("Copy")}</Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                stopSpeech();
                setText("");
                setResult("");
                setObjectWord(null);
              }}
            >{uiText("Clear")}</Button>
          </div>
        )}
        {canUsePhotoVocabulary && result && speech.error && <Notice error>{uiText(speech.error)}</Notice>}
      </form>
      {action.error && <Notice error>{action.error}</Notice>}
      {history && (
        <Modal
          title={uiText("My translation history")}
          onClose={() => setHistory(null)}
          wide
        >
          {history.length ? (
            history.map((h) => (
              <article className="history-item" key={h.id}>
                <small>
                  {dateText(h.created_at)} · {h.model_version}
                </small>
                <p>{h.source_text}</p>
                <strong>{h.translation}</strong>
              </article>
            ))
          ) : (
            <Empty title={uiText("No saved translations yet")} />
          )}
        </Modal>
      )}
    </div>
  );
}
export function AIManagement() {
  useUiLanguage();
  const { repository, data } = useApp(),
    action = useAction();
  const [jobs, setJobs] = useState(null),
    [queue, setQueue] = useState(false);
  async function load() {
    await action.run(async () => setJobs(await repository.api("/v1/ai/jobs")));
  }
  useEffect(() => {
    load();
  }, []);
  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">{uiText("THOUGHTFUL TOOLS FOR LEARNING")}</span>
          <h2>{uiText("Training runs")}</h2>
          <p>{uiText("Queue and monitor training runs. Datasets, packages, and model review are available in the tabs above.")}</p>
        </div>
        <div className="actions">
          <Button
            variant="secondary"
            icon="refresh"
            disabled={action.busy}
            onClick={load}
          >{uiText("Refresh")}</Button>
          <Button icon="plus" onClick={() => { action.setError(""); setQueue(true); }}>{uiText("Start training job")}</Button>
        </div>
      </div>
      <ModelEvidence/>
      <Stats
        items={[
          [
            "Approved datasets",
            data.records.filter(
              (r) => r.kind === "dataset" && r.status === "published",
            ).length,
            "table",
          ],
          ["Training jobs", jobs?.length ?? "—", "spark"],
          ["Active model", data.model_status?.available ? data.model_status.version : "None", "layers"],
        ]}
      />
      {!queue && action.error && <Notice error>{action.error}</Notice>}
      {jobs === null && !action.error ? (
        <Loading />
      ) : (
        <div className="record-list">
          {(jobs || []).map((job) => (
            <article className="panel" key={job.id}>
              <div className="section-heading">
                <h3>{uiText("Training run · ")}{job.id.slice(0, 8)}</h3>
                <Badge>{job.status}</Badge>
              </div>
              <p>
                {dateText(job.created_at)} · {job.configuration?.epochs}{uiText(" epochs · batch ")}{job.configuration?.batch_size}
              </p>
              <progress
                max="100"
                value={
                  job.status === "completed"
                    ? 100
                    : typeof job.progress === "number"
                      ? job.progress
                      : job.progress?.percent
                }
              />
              <small>{uiText("Stage: ")}{job.progress?.phase || job.status}</small>
              {job.error && <p className="job-error-summary">{uiText("This run reported an error. Open run details to review it.")}</p>}
              <details className="admin-disclosure"><summary>{uiText("Run details")}</summary>
              {job.error && (
                <Notice error>
                  {typeof job.error === "string"
                    ? job.error
                    : JSON.stringify(job.error)}
                </Notice>
              )}
              {job.metrics && (
                <div className="metric-list">
                  {Object.entries(job.metrics).map(([direction, value]) => (
                    <div key={direction}>
                      <strong>{direction.replaceAll("_", " ")}</strong>
                      <p>
                        {typeof value === "object"
                          ? Object.entries(value)
                              .filter(([, v]) => typeof v !== "object")
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(" · ")
                          : String(value)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {job.status === "completed" && (
                <Notice>{uiText("Training completed. Human review and measured evaluation are still required before approval and activation.")}</Notice>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  download(
                    `training-${job.id}.json`,
                    JSON.stringify(job, null, 2),
                  )
                }
              >{uiText("Download run details")}</Button>
              </details>
            </article>
          ))}
        </div>
      )}
      {jobs?.length === 0 && <Empty title={uiText("No training jobs yet")} />}
      {queue && (
        <Modal title={uiText("Start a training job")} onClose={() => setQueue(false)}>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action.run(async () => {
                await repository.api("/v1/ai/jobs", {
                  dataset_record_id: f.get("dataset"),
                  epochs: Number(f.get("epochs")),
                  batch_size: Number(f.get("batch")),
                });
                setQueue(false);
                setJobs(await repository.api("/v1/ai/jobs"));
              });
            }}
          >
            <p>{uiText("Use reviewed data with documented usage rights. Training keeps one copy of repeated pairs. Edit conflicting translations under Datasets.")}</p>
            <Select
              label={uiText("Approved dataset")}
              name="dataset"
              required
              values={[
                ["", "Choose a dataset"],
                ...data.records
                  .filter(
                    (r) => r.kind === "dataset" && r.status === "published",
                  )
                  .map((r) => [r.id, r.title]),
              ]}
            />
            <Field
              label={uiText("Epochs")}
              type="number"
              name="epochs"
              min={1}
              max={20}
              defaultValue={1}
              required
            />
            <Field
              label={uiText("Batch size")}
              type="number"
              name="batch"
              min={1}
              max={16}
              defaultValue={2}
              required
            />
            {action.error && <Notice error>{action.error}</Notice>}
            <Button type="submit" disabled={action.busy}>{uiText("Queue training job")}</Button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function ModelRegistry() {
  useUiLanguage();
  const { repository, data, refresh } = useApp(),
    action = useAction();
  const [importing, setImporting] = useState(false),
    [payload, setPayload] = useState(null),
    [notes, setNotes] = useState(""),
    [confirm, setConfirm] = useState(null);
  return (
    <>
      <div className="page-intro">
        <div>
          <span className="eyebrow">{uiText("REVIEW BEFORE RELEASE")}</span>
          <h2>{uiText("Model registry")}</h2>
          <p>{uiText("Measured results and human review guide every approval.")}</p>
        </div>
        <Button
          icon="plus"
          onClick={() => {
            setImporting(true);
            setPayload(null);
          }}
        >{uiText("Import model & evaluation")}</Button>
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
      <Notice>
        {data.model_status?.available
          ? uiText("Active model: {0} ({1})", [data.model_status.version, data.model_status.source])
          : uiText("No translation model is active. Mount and review an approved model before activation.")}
      </Notice>
      {data.active_model && (
        <Button
          variant="secondary"
          onClick={() => setConfirm({ rollback: true })}
        >{uiText("Roll back active model")}</Button>
      )}
      <div className="record-list">
        {data.models.map((model) => (
          <article className="panel" key={model.id}>
            <div className="section-heading">
              <h3>
                {model.name} · {model.version}
              </h3>
              <Badge>{model.state}</Badge>
            </div>
            <details className="admin-disclosure"><summary>{uiText("Evaluation & artifact details")}</summary>
            <small>{uiText("SHA-256: ")}{model.artifact_checksum}</small>
            <p>{model.artifact_uri}</p>
            <div className="metric-list">
              {(data.model_evaluations || [])
                .filter((e) => e.model_version_id === model.id)
                .map((e) => (
                  <div key={e.id}>
                    <strong>{e.direction}</strong>
                    <p>{uiText("BLEU ")}{e.sacrebleu}{uiText(" · chrF ")}{e.chrf} · {e.sample_count}{" "}{uiText("samples")}</p>
                    <small>{e.human_review?.notes}</small>
                  </div>
                ))}
            </div>
            </details>
            <div className="actions">
              {model.state === "candidate" && (
                <Button
                  variant="secondary"
                  onClick={() => setConfirm({ model, approve: true })}
                >{uiText("Approve reviewed model")}</Button>
              )}
              {model.state === "approved" && (
                <Button onClick={() => setConfirm({ model })}>{uiText("Activate model")}</Button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!data.models.length && <Empty title={uiText("No models registered yet")} />}
      {importing && (
        <Modal
          title={uiText("Import model & measured evaluation")}
          onClose={() => setImporting(false)}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              action.run(async () => {
                if (!payload)
                  throw new Error("Choose the model registration JSON file.");
                await repository.rpc(
                  payload.manifest?.provenance === "upstream_pretrained"
                    ? "register_pretrained_model"
                    : "register_trained_model",
                  { p_data: { ...payload, review_notes: notes } },
                );
                await refresh();
                setImporting(false);
              });
            }}
          >
            <p>{uiText("Choose a registration JSON containing the hosted artifact, checksum, provenance, and measured results for both directions.")}</p>
            <Field label={uiText("Registration JSON")}>
              <input
                type="file"
                required
                accept=".json,application/json"
                onChange={async (e) => {
                  await action.run(async () => {
                    const file = e.target.files[0];
                    if (file.size > 1000000)
                      throw new Error(
                        "Choose a registration file smaller than 1 MB.",
                      );
                    setPayload(JSON.parse(await file.text()));
                  });
                }}
              />
            </Field>
            {payload && (
              <Notice>
                {payload.name} · {payload.version}
              </Notice>
            )}
            <Field label={uiText("Human review notes")}>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                required
                minLength={20}
                rows={5}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <Button type="submit" disabled={action.busy}>{uiText("Register candidate")}</Button>
          </form>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={
            confirm.rollback
              ? uiText("Roll back active model")
              : confirm.approve
                ? uiText("Approve reviewed model")
                : uiText("Activate translation model")
          }
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm.rollback
              ? uiText("Return to the previous approved model.")
              : `${confirm.model.name} · ${confirm.model.version}`}
          </p>
          <p>
            {confirm.approve
              ? uiText("Confirm you reviewed both translation directions and their classroom suitability.")
              : uiText("The approved artifact must be mounted on the private inference service. This affects subsequent translation requests.")}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          <Button
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                if (confirm.approve)
                  await repository.rpc("approve_trained_model", {
                    p_id: confirm.model.id,
                  });
                else
                  await repository.rpc("workspace_model_action", {
                    p_id: confirm.model?.id || null,
                    p_checksum: confirm.model?.artifact_checksum || "",
                    p_rollback: !!confirm.rollback,
                  });
                await refresh();
                setConfirm(null);
              })
            }
          >{uiText("Confirm")}{" "}
            {confirm.approve
              ? uiText("approval")
              : confirm.rollback
                ? uiText("rollback")
                : uiText("activation")}
          </Button>
        </Modal>
      )}
    </>
  );
}


