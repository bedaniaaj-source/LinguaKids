export const grades = [1, 2, 3, 4, 5, 6];
export const levels = ["beginner", "developing", "independent"];
export const materialStatuses = [
  "draft",
  "classroom",
  "submitted",
  "published",
  "archived",
];
export function learningShelf(materials) {
  return materials.filter(
    (m) =>
      !(
        m.owner_id == null &&
        m.source_label ===
          "LinguaKids original starter · supplemental enrichment" &&
        [
          "A book under the tree",
          "Everyday word check",
          "Match the everyday words",
        ].includes(m.title) &&
        materials.some(
          (n) =>
            n.kind === m.kind &&
            n.grade_level === m.grade_level &&
            String(n.source_label).includes("animal adventures"),
        )
      ),
  );
}
export function materialKindMatches(material, kind) {
  return !kind || material.kind === kind || (kind === "dictionary" && material.kind === "vocabulary");
}
export function materialAvailableFor(m, child) {
  return (
    m.grade_level === child.grade_level &&
    (m.status === "published" ||
      (m.status === "classroom" && m.owner_id === child.adult_id))
  );
}
export const avatars = {
  tarsier: "🐾",
  owl: "🦉",
  turtle: "🐢",
  butterfly: "🦋",
  cat: "🐱",
  star: "⭐",
};
export const educatorNav = [
  ["journey", "Missions", "layers"],
  ["home", "Overview", "home"],
  ["lessons", "Curriculum & Lessons", "book"],
  ["plans", "My Teaching Plans", "calendar"],
  ["dictionary", "Dictionary", "letters"],
  ["translator", "Translator", "translate"],
  ["activities", "Activities & Games", "game"],
  ["stories", "Stories", "book"],
  ["quizzes", "Quiz & Worksheet Builder", "check"],
  ["sessions", "Classroom Sessions", "calendar"],
  ["students", "Students", "users"],
  ["resources", "My Resources", "folder"],
  ["downloads", "Downloads", "download"],
  ["reports", "Gradebook", "chart"],
  ["settings", "Settings", "settings"],
];
export const adminNav = [
  ["overview", "Overview", "home"],
  ["educators", "Educator Management", "users"],
  ["curriculum", "Curriculum References", "book"],
  ["resources", "Teaching Materials", "folder"],
  ["dictionary", "Dictionary", "letters"],
  ["ai", "AI Workspace", "spark"],
  ["reports", "Reports & Gradebook", "chart"],
  ["announcements", "Announcements", "bell"],
  ["settings", "Settings", "settings"],
  ["audit", "Audit Logs", "shield"],
];
export function adminLegacyDestination(section) {
  const destinations = {
    activities: "/workspace/resources?type=game",
    quizzes: "/workspace/resources?type=quiz",
    stories: "/workspace/resources?type=story",
    datasets: "/workspace/ai?tab=datasets",
    training: "/workspace/ai?tab=packages",
    models: "/workspace/ai?tab=models",
    insights: "/workspace/reports?view=participation",
  };
  return Object.hasOwn(destinations, section) ? destinations[section] : null;
}
export const materialSections = {
  lessons: "lesson",
  dictionary: "dictionary",
  activities: "game",
  quizzes: "quiz",
  stories: "story",
};
export const recordSections = {
  plans: "plan",
  sessions: "session",
  curriculum: "curriculum",
  datasets: "dataset",
  training: "training",
  announcements: "announcement",
};
export function homeFor(user) {
  if (user?.role === "parent") return "/family";
  return user?.role === "administrator"
    ? "/workspace/overview"
    : "/workspace/home";
}
export function canVisit(user, section) {
  if (user?.role === "parent") return false;
  if (user?.role === "administrator" && adminLegacyDestination(section)) return true;
  return (user?.role === "administrator" ? adminNav : educatorNav).some(
    ([key]) => key === section,
  );
}
export function materialTitle(m) {
  return m.kind === "quiz" && m.quiz_number
    ? `Quiz ${m.quiz_number} · ${m.title}`
    : m.title;
}
export function dateText(date) {
  return date
    ? new Date(date).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
}
export function errorText(error) {
  const code = error?.code;
  if (code === "invalid_credentials")
    return "Incorrect email or password. Please try again.";
  if (code === "email_not_confirmed")
    return "Verify your email first. Check your inbox and spam folder.";
  if (
    [
      "otp_expired",
      "flow_state_expired",
      "flow_state_not_found",
      "bad_code_verifier",
    ].includes(code)
  )
    return "This link has expired or cannot be opened here. Request a new link and open the latest email in this same browser.";
  if (["over_email_send_rate_limit", "over_request_rate_limit"].includes(code))
    return "Please wait a few minutes before requesting another email.";
  if (code === "same_password")
    return "Choose a password different from your current one.";
  if (error instanceof TypeError && /fetch/i.test(error.message))
    return "Cannot connect. Check your internet connection and try again.";
  return error?.message || String(error || "Please try again.");
}
export function parsePairs(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) throw new Error("Add at least one English–Filipino pair.");
  return lines.map((line, i) => {
    const [en, fil, ...extra] = line.split("|").map((s) => s.trim());
    if (!en || !fil || extra.length)
      throw new Error(`Line ${i + 1}: use English | Filipino.`);
    return { en, fil };
  });
}
export function validatePairs(pairs) {
  const seen = new Map();
  const unique = [];
  const normalize = (value) => value.trim().toLowerCase().replace(/\s+/g, " ");
  for (const [index, pair] of pairs.entries()) {
    const row = index + 1;
    const en = pair.en ?? pair.english ?? "";
    const fil = pair.fil ?? pair.filipino ?? "";
    const source = normalize(en), target = normalize(fil);
    if (!source || !target)
      throw new Error(`Pair ${row} needs English and Filipino text.`);
    const previous = seen.get(source);
    if (previous) {
      if (previous.target !== target)
        throw new Error(`Pairs ${previous.row} and ${row} have different Filipino translations for “${en.trim().slice(0, 120)}”. Review both pairs.`);
      continue;
    }
    seen.set(source, { target, row });
    unique.push({ en: en.trim(), fil: fil.trim() });
  }
  return unique;
}
export function parseCsv(text) {
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if ((c === "," || c === "\n" || c === undefined) && !quoted) {
      row.push(cell.replace(/\r$/, ""));
      cell = "";
      if (c !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += c ?? "";
  }
  if (quoted) throw new Error("The CSV contains an unfinished quoted field.");
  if (!rows.length) throw new Error("The CSV is empty.");
  const header = rows.shift().map((s) => s.toLowerCase().trim());
  const en = header.findIndex((s) =>
    ["en", "english", "source_text"].includes(s),
  );
  const fil = header.findIndex((s) =>
    ["fil", "filipino", "tagalog", "target_text"].includes(s),
  );
  if (en < 0 || fil < 0)
    throw new Error("CSV headers must include english and filipino.");
  return validatePairs(
    rows.map((row) => ({
      en: (row[en] || "").trim(),
      fil: (row[fil] || "").trim(),
    })),
  );
}
export function csvText(rows) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let text = String(value ?? "");
            if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
            return '"' + text.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
export function download(name, content, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function quizQuestionSetRevision(value) {
  const revision = value.quiz_application_revision ??
    (value.material_id ? value.material_snapshot : value)?.body?.quiz_application_revision;
  return Number.isInteger(revision) && revision > 0 ? revision : 0;
}
export function reportedMaterialVersion(value) {
  const version = value.material_version ?? value.version ?? 1;
  const revision = quizQuestionSetRevision(value);
  return revision ? `${version}.${revision}` : String(version);
}
export function quizIdentity(value) {
  return `${value.material_id || value.id}:${value.grade_level ?? 0}:${value.quiz_number ?? "legacy"}:v${reportedMaterialVersion(value)}`;
}
export function recordedQuizAttempts(data) {
  const byId = new Map((data.materials || []).map((m) => [m.id, m])),
    seen = new Set();
  return (data.attempts || [])
    .filter((a) => {
      const identity = a.submission_id || a.id;
      if (identity && seen.has(identity)) return false;
      if (identity) seen.add(identity);
      return (a.activity_kind || byId.get(a.material_id)?.kind) === "quiz";
    })
    .map((a) => {
      const m = byId.get(a.material_id);
      return {
        ...a,
        activity_kind: "quiz",
        grade_level: a.grade_level ?? m?.grade_level,
        quiz_number: a.quiz_number ?? m?.quiz_number,
        material_title: a.material_title ?? m?.title,
      };
    });
}
export function latestQuizAttempts(attempts) {
  const map = new Map();
  for (const attempt of attempts.filter((a) => a.activity_kind === "quiz" && a.assessment_type !== 'pending_online_scoring' && a.correct_count != null && a.total_count > 0)) {
    const key = `${attempt.child_id}:${quizIdentity(attempt)}`,
      previous = map.get(key);
    if (
      !previous ||
      new Date(attempt.completed_at) > new Date(previous.completed_at) ||
      (attempt.completed_at === previous.completed_at &&
        String(attempt.id) > String(previous.id))
    )
      map.set(key, attempt);
  }
  return [...map.values()];
}
export function gradebookMatrix(data, children, grade = "") {
  const recorded = recordedQuizAttempts(data),
    latest = latestQuizAttempts(recorded),
    best = new Map(),
    columns = new Map();
  for (const attempt of recorded) {
    if (attempt.assessment_type === 'pending_online_scoring' || attempt.correct_count == null || !(attempt.total_count > 0)) continue;
    const key = attempt.child_id + ':' + quizIdentity(attempt);
    const previous = best.get(key);
    if (!previous || attempt.correct_count * previous.total_count > previous.correct_count * attempt.total_count) best.set(key, attempt);
  }
  for (const m of learningShelf(data.materials || []))
    if (m.kind === "quiz" && ["published", "classroom"].includes(m.status)) {
      const key = quizIdentity(m);
      columns.set(key, { ...m, key });
    }
  for (const a of latest) {
    const key = quizIdentity(a);
    if (!columns.has(key))
      columns.set(key, {
        id: a.material_id,
        key,
        title: a.material_title,
        version: a.material_version ?? a.version,
        quiz_application_revision: quizQuestionSetRevision(a),
        kind: "quiz",
        grade_level: a.grade_level,
        quiz_number: a.quiz_number,
        status: "archived",
        historical: true,
      });
  }
  const selected = [...columns.values()]
    .filter(
      (m) =>
        (!grade || m.grade_level === Number(grade)) &&
        (children.some((c) => c.grade_level === m.grade_level) ||
          latest.some(
            (a) =>
              quizIdentity(a) === m.key &&
              children.some((c) => c.id === a.child_id),
          )),
    )
    .sort(
      (a, b) =>
        a.grade_level - b.grade_level ||
        (a.quiz_number || 0) - (b.quiz_number || 0) ||
        String(a.title).localeCompare(String(b.title)),
    );
  return {
    columns: selected,
    rows: children.map((child) => ({
      child,
      cells: selected.map((m) => {
        const attempt = latest.find(
          (a) => a.child_id === child.id && quizIdentity(a) === m.key,
        );
        if (attempt)
          return {
            kind: "score",
            text: `${attempt.correct_count}/${attempt.total_count}`,
            attempt,
            best: best.get(child.id + ':' + m.key),
          };
        const assigned = !m.historical && materialAvailableFor(m, child);
        return {
          kind: assigned ? "missing" : "unassigned",
          text: assigned ? "No attempt" : "Not assigned",
        };
      }),
    })),
  };
}
export function worksheetHtml(material, document) {
  const escape = (value) =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  const questionList = (questions) => `<ol class="questions">${questions.map((question) => {
    const choices = (question.options || []).map((option, index) =>
      `<li><span>${String.fromCharCode(65 + index)}.</span> ${escape(option.text)}</li>`
    ).join("");
    return `<li><strong>${escape(question.prompt)}</strong><ul class="choices">${choices}</ul></li>`;
  }).join("")}</ol>`;
  const title = escape(document?.title || materialTitle(material));
  const kind = document?.label || 'Worksheet';
  const fields = !document || material.kind === 'quiz'
    ? '<div class="fields"><span>Name</span><span>Grade &amp; section</span><span>Date</span></div>' : '';
  const sections = document ? document.sections.map(section => {
    const list = section.ordered ? 'ol' : 'ul';
    const pairs = section.pairs?.map(({en, fil}) => `<tr><td>${escape(en)}</td><td lang="fil">${escape(fil)}</td></tr>`).join('');
    return `<section>
      <h2>${escape(section.title)}</h2>
      ${section.text ? `<p>${escape(section.text)}</p>` : ''}
      ${section.items?.length ? `<${list}>${section.items.map(item => `<li>${escape(item)}</li>`).join('')}</${list}>` : ''}
      ${section.pages?.length ? `<div class="passages">${['english','filipino'].map(language => {
        const paragraphs = section.pages.filter(page => page[language]);
        return paragraphs.length ? `<div lang="${language === 'english' ? 'en' : 'fil'}"><h3>${language === 'english' ? 'English' : 'Filipino'}</h3>${paragraphs.map(page => `<p>${escape(page[language])}</p>`).join('')}</div>` : '';
      }).join('')}</div>` : ''}
      ${pairs ? `<table><thead><tr><th scope="col">English</th><th scope="col">Filipino</th></tr></thead><tbody>${pairs}</tbody></table>` : ''}
      ${section.questions?.length ? questionList(section.questions) : ''}
      ${section.responseLines ? `<div class="response" aria-hidden="true">${'<div></div>'.repeat(section.responseLines)}</div>` : ''}
    </section>`;
  }).join('') : `<p>Circle the letter of your answer for each question.</p>${questionList(material.body?.questions || [])}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { font: 16px/1.55 Arial, sans-serif; color: #253349; }
    main { max-width: 760px; margin: 32px auto; padding: 0 16px; overflow-wrap: anywhere; }
    header { padding-bottom: 14px; border-bottom: 2px solid #253349; }
    header p, h1 { margin: 0; }
    h1 { margin-top: 4px; font-size: 1.6rem; line-height: 1.25; }
    h2, h3 { font-size: 1.1rem; break-after: avoid; }
    section { margin-block: 20px; }
    .fields { display: flex; flex-wrap: wrap; gap: 12px 24px; margin-top: 18px; }
    .fields span { display: inline-block; flex: 1 1 140px; border-bottom: 1px solid #68758a; }
    .questions { padding-left: 1.6em; }
    .questions > li { break-inside: avoid; padding: 12px 0; border-top: 1px solid #ccd4df; }
    .choices { list-style: none; padding: 0; margin: 6px 0 0; }
    .choices li { display: grid; grid-template-columns: 1.4em 1fr; padding: 3px 0; }
    .passages { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 235px), 1fr)); gap: 20px; }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th, td { border-bottom: 1px solid #ccd4df; padding: 6px 12px; }
    .response { break-inside: avoid; }
    .response div { height: 29px; border-bottom: 1px solid #ccd4df; }
    @media print { main { max-width: none; margin: 0; padding: 0; } }
  </style>
</head>
<body>
  <main>
    <header><p>LinguaKids · Grade ${escape(material.grade_level)} · ${escape(kind)}</p><h1>${title}</h1></header>
    ${fields}
    ${sections}
    ${document?.source ? `<footer>DepEd topic reference · <a href="${escape(document.source.url)}">${escape(document.source.title)}</a></footer>` : ''}
  </main>
</body>
</html>`;
}
export function progressSummary(data) {
  const attempts = data.attempts || [],
    children = data.children || [];
  const quizzes = latestQuizAttempts(attempts);
  const total = quizzes.reduce((n, a) => n + a.total_count, 0);
  return {
    students: children.filter((c) => c.active).length,
    participants: new Set(attempts.map((a) => a.child_id)).size,
    completed: attempts.length,
    score: total
      ? Math.round(
          (quizzes.reduce((n, a) => n + a.correct_count, 0) / total) * 100,
        )
      : null,
    stars: attempts.reduce((n, a) => n + (a.stars || 0), 0),
  };
}
export const safeWebUrl = (url) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol)
      ? url
      : undefined;
  } catch {
    return undefined;
  }
};
