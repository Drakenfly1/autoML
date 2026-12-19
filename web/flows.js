// Flow events are ordered by SQLite insertion, including events in the same millisecond.
let focusedRun, cloudKind;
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
  return `<div class="flow-intro"><h1>Flows</h1>
 ${choose("Exécution", "flowId", state.jobs.map((x) => opt(x.id, states[x.state] + " · " + originName(x) + " → " + x.config.target + " · " + date(x.created) + " · " + x.id.slice(0, 7), j.id === x.id)).join(""))}
 ${action("refresh", "Actualiser", "rotate-ccw", "icon")}</div><div id="flow-panel">Connexion au journal…</div>`;
}

// Each recorded transition closes the prior attempt. No synthetic progress.
function taskRuns(events) {
  const counts = new Map();
  const tasks = [];
  for (const [i, event] of events.entries()) {
    if (!running(event.state)) break;
    const next = events[i + 1];
    const stage = stages.indexOf(event.step);
    const trial = stage >= 2 && stage <= 7;
    const number = (counts.get(stage) || 0) + 1;
    counts.set(stage, number);
    tasks.push({
      id: String(i),
      stage,
      label: event.step,
      number,
      trial,
      start: event.ts,
      end: next?.ts,
      state: next ? (running(next.state) ? "done" : next.state) : event.state,
    });
  }
  return tasks;
}

const graphState = {
  queued: "PENDING",
  running: "RUNNING",
  done: "COMPLETED",
  failed: "FAILED",
  cancelled: "CANCELLED",
};
const colors = {
  PENDING: "#8892ab",
  RUNNING: "#2377ef",
  COMPLETED: "#15976a",
  FAILED: "#de434c",
  CANCELLED: "#778399",
};
const lowMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let liveFlow;
function closeFlow() {
  if (!liveFlow) return;
  liveFlow.stream?.close();
  clearInterval(liveFlow.clock);
  clearTimeout(liveFlow.playback);
  clearTimeout(liveFlow.timeout);
  clearTimeout(liveFlow.retry);
  liveFlow = null;
}

// The official renderer owns its PixiJS globals and worker in a separate document.
function prefectData(view, win) {
  // Keep each stage ID stable as its individual trials arrive.
  const list = [];
  for (const task of view.tasks) {
    const prev = list.at(-1);
    if (!view.expanded && prev?.stage === task.stage) {
      prev.end = task.end;
      prev.state = task.state;
    } else list.push({ ...task });
  }
  const nodes = new win.Map();
  const at = (ts) => new win.Date(ts * 1000);
  list.forEach((t, i) => {
    nodes.set(t.id, {
      kind: "task-run",
      id: t.id,
      label:
        t.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "") +
        (view.expanded && t.trial ? " " + t.number : ""),
      state_type: graphState[t.state],
      start_time: at(t.start),
      end_time: t.end == null ? null : at(t.end),
      parents: i ? [{ id: list[i - 1].id }] : [],
      children: i + 1 < list.length ? [{ id: list[i + 1].id }] : [],
    });
  });
  return {
    root_node_ids: [list[0].id],
    start_time: at(view.data.created),
    end_time: list.at(-1).end == null ? null : at(list.at(-1).end),
    nodes,
  };
}

function mountPrefect(v) {
  const frame = $("#prefect");
  const fallback = () => {
    if (liveFlow !== v || !frame.isConnected) return;
    v.graphics = null;
    $("#graph-help").textContent =
      "Rendu WebGL indisponible · chronologie accessible";
    v.mode = "table";
    frame.hidden = true;
    $("#graph-options").hidden = true;
    $("#task-times").hidden = false;
    waterfall(v);
  };
  v.timeout = setTimeout(fallback, 8000);
  frame.onload = () => {
    if (liveFlow !== v || !frame.isConnected) return;
    const win = frame.contentWindow;
    const api = win["prefect-graphs"];
    if (!api) return fallback();
    win.addEventListener("unhandledrejection", fallback);
    win.addEventListener("error", fallback);
    try {
      v.graphics = api;
      api.emitter.on("layoutSettingsCreated", () => {
        api.setVerticalMode("waterfall");
        api.setHorizontalMode(v.mode);
      });
      api.emitter.on("applicationCreated", (app) =>
        app.view.addEventListener("webglcontextlost", fallback),
      );
      api.emitter.on("viewportCreated", (vp) => (v.viewport = vp));
      api.emitter.on("itemSelected", (item) => {
        if (liveFlow !== v) return;
        v.pick = item?.kind === "task-run" ? Number(item.id) : null;
        details(v);
      });
      api.emitter.on("runDataCreated", () => clearTimeout(v.timeout));
      api.emitter.on("runDataUpdated", () => {
        if (v.fit && liveFlow === v)
          win.setTimeout(
            () => api.centerViewport({ animate: !lowMotion() }),
            200,
          );
      });
      win.addEventListener("wheel", () => (v.fit = false), { passive: true });
      win.addEventListener("pointerdown", () => (v.fit = false));
      api.start({
        stage: win.document.body,
        config: {
          runId: v.job.id,
          theme: document.documentElement.classList.contains("dark")
            ? "dark"
            : "light",
          fetch: () => prefectData(v, win),
          animationDuration: lowMotion() ? 0 : 160,
          styles: () => ({
            font: { fontFamily: "Inter Variable", type: "WebFont" },
            rowGap: 10,
            columnGap: 22,
            nodeHeight: 30,
            node: (node) => ({ background: colors[node.state_type] }),
          }),
        },
      });
    } catch {
      fallback();
    }
  };
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>@font-face{font-family:"Inter Variable";src:url(/vendor/inter-latin-wght-normal.woff2)}body,html{height:100%;margin:0;overflow:hidden}canvas{display:block}</style><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/vendor/graphs.umd.js"></script></head><body></body></html>`;
}

function resetGraph(v) {
  clearTimeout(v.timeout);
  $("#prefect").replaceWith(document.createElement("iframe"));
  const frame = $("#graph-area iframe");
  frame.id = "prefect";
  frame.title = "Graphe des tâches Prefect";
  v.fit = true;
  v.pick = null;
  v.graphics = null;
  v.viewport = null;
  if (v.mode === "table") frame.hidden = true;
  else mountPrefect(v);
}

function initPanel(v) {
  const j = v.job;
  $("#flow-panel").innerHTML = `<div class="flow-summary row">
 <div class="flex"><span id="flow-status" role="status"></span><b id="flow-name"></b><span id="flow-clock"></span></div>
 <div class="flex" id="flow-actions"></div></div>
 <section class="card flow-card">
 <div class="row"><div class="flex"><h3>Graphe d’exécution</h3><span id="flow-network"></span></div>
 <div class="flex flow-controls" id="graph-options"><label><input type="checkbox" id="each-trial">Tous les essais</label><select aria-label="Disposition du graphe" id="flow-layout"><option value="temporal">Chronologie</option><option value="dependency">Dépendances</option><option value="table">Durées par tâche</option></select>
 <button data-flow="minus" aria-label="Zoom arrière">−</button><button data-flow="plus" aria-label="Zoom avant">+</button><button data-flow="fit" title="Recentrer" aria-label="Recentrer">${icon("scan-line")}</button></div></div>
 <div id="graph-area"><iframe id="prefect" title="Graphe des tâches Prefect"></iframe><div id="task-times" hidden></div></div>
 <div class="row legend"><div class="flex"><span class="running">En cours</span><span class="done">Terminé</span><span class="failed">Échec</span><span class="cancelled">Annulé</span></div><span id="graph-help">Molette pour zoomer · glisser pour déplacer</span></div>
 <div id="stage-rail">${stages.map((name, i) => `<button data-flow="stage" data-idx="${i}" title="${name}"><i></i>${i === 0 ? "File" : name}</button>`).join("")}</div>
 <div class="row flow-foot"><span>${esc(j.config.metric)} · ${j.config.folds} plis</span><b id="trial-count"></b></div>
 </section>
 <div id="run-error" class="error" role="alert"></div>
 <section class="card flow-journal"><div class="row"><h3 id="stage-title"></h3><button data-flow="track">Suivre la tâche active</button></div><div id="stage-log"></div></section>
 ${j.config.parent ? action("flow:" + j.config.parent, "Voir l’origine", "git-fork") : ""}`;
  $("#flow-panel").onclick = (e) => {
    const b = e.target.closest("[data-flow]");
    if (!b) return;
    const act = b.dataset.flow;
    if (act === "stage" || act === "track") {
      v.pick =
        act === "stage"
          ? v.tasks.findLastIndex((t) => t.stage === Number(b.dataset.idx))
          : null;
      details(v);
    } else if (act === "fit") {
      v.fit = true;
      v.graphics?.centerViewport({ animate: !lowMotion() });
    } else if (act === "replay") replay(v);
    else if (act === "stop") finishReplay(v);
    else if (act === "pick") {
      v.pick = Number(b.dataset.idx);
      details(v);
    } else {
      v.fit = false;
      v.viewport?.zoomPercent(act === "plus" ? 0.25 : -0.2, true);
    }
  };
  $("#each-trial").onchange = (e) => {
    v.expanded = e.target.checked;
    resetGraph(v);
    details(v);
  };
  $("#flow-layout").onchange = (e) => {
    v.mode = e.target.value;
    const tableMode = v.mode === "table";
    $("#each-trial").parentElement.hidden = tableMode;
    $("#task-times").hidden = !tableMode;
    $("#prefect").hidden = tableMode;
    $("#graph-help").hidden = tableMode;
    for (const b of document.querySelectorAll("#graph-options button"))
      b.hidden = tableMode;
    if (tableMode) waterfall(v);
    else if (v.graphics) {
      v.fit = true;
      v.graphics.setHorizontalMode(v.mode);
      v.graphics.centerViewport();
    } else resetGraph(v);
  };
}

function waterfall(v) {
  if ($("#task-times").hidden) return;
  const base = v.data.created,
    end = v.tasks.at(-1).end ?? v.now;
  const pct = (x) => (100 * x) / Math.max(0.001, end - base);
  if (v.renderedTasks === v.tasks) {
    Array.from($("#task-times").children).forEach((button, i) => {
      const t = v.tasks[i];
      const bar = button.querySelector("b");
      bar.style.left = pct(t.start - base) + "%";
      bar.style.width = pct((t.end ?? end) - t.start) + "%";
      button.lastChild.textContent = duration((t.end ?? end) - t.start);
    });
    return;
  }
  v.renderedTasks = v.tasks;
  $("#task-times").innerHTML = v.tasks
    .map(
      (t, i) =>
        `<button data-flow="pick" data-idx="${i}" class="${t.state}"><span>${esc(t.label)} ${t.trial ? t.number : ""}</span><i><b style="left:${pct(t.start - base)}%;width:${pct((t.end ?? end) - t.start)}%"></b></i>${duration((t.end ?? end) - t.start)}</button>`,
    )
    .join("");
}

function details(v) {
  const selected = v.tasks[v.pick] || v.tasks.at(-1);
  const items = v.tasks.filter((t) => t.stage === selected.stage);
  $("#stage-title").textContent = selected.label + " · Journal";
  $('[data-flow="track"]').hidden = v.pick == null;
  document.querySelectorAll("#stage-rail button").forEach((b, i) => {
    const task = v.tasks.findLast((t) => t.stage === i);
    b.className = task?.state || "pending";
    b.disabled = !task;
    b.setAttribute("aria-pressed", String(i === selected.stage));
  });
  $("#stage-log").innerHTML = table(
    ["Début", "Tâche", "Durée", "État"],
    items.map((t) => [
      date(t.start),
      t.trial ? "Essai " + t.number : esc(t.label),
      t.end == null
        ? '<span id="task-clock"></span>'
        : duration(t.end - t.start),
      `<span class="run-state ${t.state}">${states[t.state]}</span>`,
    ]),
  );
  const row = $("#stage-log tbody").rows[items.indexOf(selected)];
  row.classList.add("highlight");
  tick(v);
}

function tick(v) {
  if (!v.tasks?.length || v.disconnected) return;
  const last = v.tasks.at(-1);
  v.now =
    last.end ??
    (v.playing
      ? v.position +
        (v.nextPosition - v.position) *
          Math.min(1, (performance.now() - v.started) / 1100)
      : v.data.now + (performance.now() - v.received) / 1000);
  $("#flow-clock").textContent = duration(v.now - v.data.created);
  if ($("#task-clock"))
    $("#task-clock").textContent = duration(v.now - last.start);
  if (!$("#task-times").hidden) waterfall(v);
}

function draw(v, events) {
  const j = v.job;
  const tail = events.at(-1);
  const status = tail.state;
  v.tasks = taskRuns(events);
  const last = v.tasks.at(-1);
  const terminal = !running(status);
  const actions = running(status)
    ? canEdit()
      ? action("cancel:" + j.id, "Annuler", "circle-stop")
      : ""
    : status === "done"
      ? action("view:" + j.id, "Ouvrir le modèle", "boxes", "primary")
      : canEdit()
        ? action("retry:" + j.id, "Relancer", "rotate-ccw", "primary")
        : "";
  if (v.prevStatus !== status || v.wasPlaying !== v.playing)
    $("#flow-actions").innerHTML = v.playing
      ? '<button data-flow="stop">Fin de lecture</button>'
      : (terminal
          ? '<button data-flow="replay">↻ Revoir le flow</button>'
          : "") + actions;
  v.prevStatus = status;
  v.wasPlaying = v.playing;
  $("#flow-status").innerHTML =
    `<span class="run-state ${status}">${v.playing ? "Relecture" : states[status]}</span>`;
  $("#flow-network").textContent = v.playing
    ? "Lecture par étapes"
    : terminal
      ? "Historique"
      : "En direct";
  $("#flow-name").textContent =
    last.label + (last.trial ? " · Essai " + last.number : "");
  $("#trial-count").textContent =
    tail.n + " / " + (1 + j.config.trials * 5) + " essais terminés";
  $("#run-error").textContent = status === "failed" ? tail.step : "";
  details(v);
}

// Playback stretches short attempts for readability, never submits a job.
function replay(v) {
  v.playing = true;
  v.clock = setInterval(() => tick(v), 100);
  v.priorMode = v.mode;
  if (v.mode !== "table") v.mode = "dependency";
  $("#flow-layout").value = v.mode;
  $("#flow-layout").disabled = true;
  let i = 0;
  function advance() {
    if (!v.playing || v !== liveFlow) return;
    const events = v.data.events;
    if (i >= events.length - 1) return finishReplay(v);
    v.position = events[i].ts;
    v.nextPosition = events[i + 1].ts;
    v.started = performance.now();
    draw(v, events.slice(0, i + 1));
    if (i === 0) resetGraph(v);
    i++;
    v.playback = setTimeout(advance, 1100);
  }
  advance();
}
function finishReplay(v) {
  clearTimeout(v.playback);
  clearInterval(v.clock);
  v.playing = false;
  if (!$("#graph-options").hidden) v.mode = v.priorMode;
  $("#flow-layout").value = v.mode;
  $("#flow-layout").disabled = false;
  v.pick = null;
  draw(v, v.data.events);
  resetGraph(v);
}

function follow() {
  const job = state.jobs.find((j) => j.id === focusedRun);
  if (!job || !$("#flow-panel")) return;
  const v = (liveFlow = { job, mode: "temporal", fit: true, pick: null });
  function accept(data) {
    if (liveFlow !== v) return;
    const first = !v.data;
    const terminal = !running(data.state);
    const changed =
      first || v.disconnected || data.events.length !== v.data.events.length;
    v.disconnected = false;
    v.data = data;
    v.received = performance.now();
    if (terminal) {
      v.stream?.close();
      clearInterval(v.clock);
    }
    if (!changed) return;
    const opt = $("[name=flowId]").selectedOptions[0];
    opt.textContent = opt.textContent.replace(
      /^[^·]+/,
      states[data.state] + " ",
    );
    if (!data.events.length || !running(data.events[0].state)) {
      $("#flow-panel").innerHTML =
        `<section class="card"><h3>${esc(data.step)}</h3><p>${data.step === "Modèle importé" ? "Modèle restauré sans entraînement local." : "Aucun journal détaillé pour cette ancienne exécution."}</p>${job.result ? action("view:" + job.id, "Ouvrir le modèle", "boxes") : ""}</section>`;
      return;
    }
    if (first) initPanel(v);
    draw(v, data.events);
    if (first) {
      mountPrefect(v);
      if (!terminal) v.clock = setInterval(() => tick(v), 100);
    }
  }
  const url = "flows/" + job.id;
  async function snapshot() {
    try {
      const data = await request(url);
      accept(data);
      if (liveFlow === v && running(data.state))
        v.retry = setTimeout(snapshot, 700);
    } catch (e) {
      if (liveFlow !== v) return;
      closeFlow();
      $("#flow-panel").textContent =
        "Suivi interrompu. Actualisez pour réessayer.";
      notice(e.message);
    }
  }
  if (!running(job.state) || !window.EventSource) return snapshot();
  const stream = (v.stream = new EventSource(
    "/api/" + project.id + "/" + url + "/stream",
  ));
  stream.onmessage = (e) => accept(JSON.parse(e.data));
  stream.addEventListener("revoked", () => {
    if (v !== liveFlow) return;
    closeFlow();
    $("#flow-panel").textContent = "Accès interrompu.";
  });
  stream.onerror = () => {
    stream.close();
    if (liveFlow !== v) return;
    v.disconnected = true;
    if ($("#flow-network")) $("#flow-network").textContent = "Reconnexion…";
    snapshot();
  };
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
