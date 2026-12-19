// Flow events are ordered by SQLite insertion, including events in the same millisecond.
let focusedRun, chosenStage, cloudKind;
const states = {
  queued: "En attente",
  running: "En cours",
  failed: "Échec",
  cancelled: "Annulé",
  done: "Terminé",
};
const stages = [
  "En attente",
  "Préparation",
  "Référence",
  "Linéaire",
  "Arbre",
  "Forêt",
  "Boosting",
  "Voisins",
  "Explications",
  "Registre MLflow",
];
const running = (s) => ["running", "queued"].includes(s);
const duration = (seconds) =>
  seconds < 60
    ? Math.max(0, seconds).toFixed(2) + " s"
    : Math.floor(seconds / 60) + " min " + Math.floor(seconds % 60) + " s";
const originName = (j) => fileFor(j.dataset)?.name || "Modèle importé";

function flows() {
  if (!state.jobs.length)
    return empty(
      "waypoints",
      "Aucune exécution",
      "Lancez une expérience pour suivre ses étapes ici.",
      2,
      "Configurer une expérience",
    );
  const j = state.jobs.find((job) => job.id === focusedRun) || state.jobs[0];
  focusedRun = j.id;
  return `<div class="row"><div><div class="tag">Orchestration</div><h1>Flows</h1></div>${action("refresh", "Actualiser", "rotate-ccw")}</div>
 ${choose("Exécution", "flowId", state.jobs.map((x) => opt(x.id, states[x.state] + " · " + originName(x) + " → " + x.config.target + " · " + date(x.created) + " · " + x.id.slice(0, 7), j.id === x.id)).join(""))}
 <div id="flow-panel" aria-live="polite">Chargement des étapes…</div>`;
}

function tracePanel(j, data) {
  const { events: eventsLog, state: status, now, step } = data;
  const terminal = !running(status);
  const last = eventsLog.at(-1);
  const activeEvents = eventsLog.filter((e) => running(e.state));
  const current = activeEvents.at(-1)?.step;
  const idx = stages.indexOf(current);
  const total = j.config.trials * 5 + 1;
  const elapsed = (terminal ? last?.ts : now) - data.created;
  const actions = running(status)
    ? canEdit()
      ? action("cancel:" + j.id, "Annuler", "circle-stop")
      : ""
    : status === "done"
      ? action("view:" + j.id, "Ouvrir le modèle", "boxes", "primary")
      : canEdit()
        ? action("retry:" + j.id, "Relancer", "rotate-ccw", "primary")
        : "";
  const header = `<section class="card flow-head">
 <div class="row"><div class="flex"><span class="pill ${status}">${states[status]}</span><b>${esc(j.config.metric)}</b> · ${j.config.folds} plis</div>${actions}</div>
 <p>${date(j.created)} · ${eventsLog.length ? duration(elapsed) : "Durée inconnue"} · ${data.n} / ${total} essais terminés</p>
 <progress max="${total}" value="${data.n}"></progress>
 ${status === "failed" ? `<p class="error">${esc(step)}</p>` : ""}
 ${j.config.parent ? action("flow:" + j.config.parent, "Voir l’origine", "git-fork") : ""}
 </section>`;
  if (!activeEvents.length)
    return (
      header +
      `<p>${step === "Modèle importé" ? "Modèle restauré sans réentraînement." : "Aucun journal détaillé pour cette ancienne exécution."}</p>`
    );
  const selectedIdx = chosenStage ?? idx;
  const end = terminal ? last.ts : now;
  const graph = stages
    .map((name, i) => {
      const items = activeEvents.filter((e) => e.step === name);
      const next = activeEvents.find((e) => stages.indexOf(e.step) > i);
      const state = items.length ? (next ? "done" : status) : "pending";
      const span = items.length
        ? duration((next?.ts ?? end) - items[0].ts)
        : "—";
      return `<button type="button" class="node ${state}" data-act="stage:${i}" aria-pressed="${i === selectedIdx}" title="${states[state] || "Non démarré"}">
   ${icon(state === "done" ? "check" : state === "failed" ? "x" : state === "cancelled" ? "circle-stop" : "clock")}<b>${name}</b><span>${span}</span></button>`;
    })
    .join("");
  const entries = activeEvents.filter((e) => e.step === stages[selectedIdx]);
  const journal = entries.map((e, i) => {
    const next = eventsLog[eventsLog.indexOf(e) + 1];
    return [
      date(e.ts),
      selectedIdx >= 2 && selectedIdx <= 7 ? "Essai " + (i + 1) : esc(e.step),
      duration((next?.ts ?? now) - e.ts),
      next
        ? next.state === "running"
          ? "Terminé"
          : states[next.state]
        : states[e.state],
    ];
  });
  return (
    header +
    `<section class="card"><div class="row"><h3>Étapes du pipeline</h3><small>${terminal ? "Journal conservé" : "Suivi automatique · 1,5 s"}</small></div>
 <div class="pipeline">${graph}</div>
 <h3>${stages[selectedIdx] || "Exécution"} · Journal</h3>${journal.length ? table(["Début", "Tâche", "Durée", "État"], journal) : "<p>Cette étape n’a pas démarré.</p>"}</section>`
  );
}
async function follow() {
  const key = stamp;
  clearTimeout(poll);
  const j = state.jobs.find((j) => j.id === focusedRun);
  if (!j || !$("#flow-panel")) return;
  try {
    const data = await request("flows/" + j.id);
    if (key !== stamp || !$("#flow-panel") || focusedRun !== j.id) return;
    if (j.state !== data.state) {
      if (!running(data.state)) return render();
      j.state = data.state;
      const opt = $("[name=flowId]").selectedOptions[0];
      opt.textContent = opt.textContent.replace(
        /^[^·]+/,
        states[data.state] + " ",
      );
    }
    $("#flow-panel").innerHTML = tracePanel(j, data);
    if (running(data.state)) poll = setTimeout(follow, 1500);
  } catch (e) {
    if (key === stamp) notice(e.message);
  }
}
function cloudDialog(kind) {
  cloudKind = kind;
  const csv = kind === "csv";
  show(
    csv ? "Importer un CSV distant" : "Restaurer un modèle",
    `<form id="cloud" autocomplete="off"><p>Utilisez un lien HTTPS direct, public ou signé, vers Amazon S3, Google Cloud Storage, Azure Blob ou GitHub Raw. Les redirections sont refusées.</p>
 ${csv ? field("Nom du fichier", "name", "text", 'required value="cloud.csv" maxlength="120"') : "<p>Paquet .nexora signé par cette installation uniquement. La restauration ne modifie pas le déploiement actif.</p>"}
 ${field("URL privée ou publique", "url", "url", 'required maxlength="8192" placeholder="https://…" autocomplete="off"')}
 <button class="primary">Importer · ${csv ? 20 : 100} Mo max. ${icon("cloud-upload")}</button></form>
 ${csv ? "" : `<form id="restore"><label>Ou choisir un fichier local<input required type="file" name="file" accept=".nexora"></label><button>Restaurer ce fichier</button></form>`}`,
  );
}
