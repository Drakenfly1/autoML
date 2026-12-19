const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (x) => "&#" + x.charCodeAt(0) + ";");
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24">${icons[k]}</svg>`;
const brand = `<div class="brand"><svg viewBox="0 0 32 32"><path stroke-linecap="round" d="M3 25V7Q3 1 8 7L24 25Q29 31 29 25V7M13 25V19M19 7V13"/></svg>Nexora<em>AI</em></div>`;
const pages = [
  ["Accueil", "house"],
  ["Données", "database"],
  ["Expériences", "flask-conical"],
  ["Modèles", "boxes"],
  ["Déploiements", "rocket"],
  ["Suivi", "activity"],
  ["Projet", "settings"],
  ["Flows", "waypoints"],
];
const link = (n, t) =>
  `<a class="primary" href="#${n}">${t} ${icon("arrow-right")}</a>`;
const action = (id, t, k = "arrow-right", cls = "") =>
  `<button type="button" class="${cls}" data-act="${id}" title="${esc(t)}">${cls === "icon" ? "" : esc(t)}${icon(k)}</button>`;
const field = (title, name, type = "text", attrs = "") =>
  `<label>${esc(title)}<input type="${type}" name="${esc(name)}" ${attrs}></label>`;
const opt = (value, label, selected = false) =>
  `<option value="${esc(value)}" ${selected ? "selected" : ""}>${esc(label)}</option>`;
const choose = (title, name, options) =>
  `<label>${title}<select name="${name}" required>${options}</select></label>`;
const table = (labels, rows) =>
  `<div class="scroll"><table><thead><tr>${labels.map((v) => `<th>${v}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const bubble = (k) => `<div class="bubble">${icon(k)}</div>`;
const empty = (k, t, msg, n, cta) =>
  `<section class="card empty">${bubble(k)}<h2>${t}</h2><p>${msg}</p>${link(n, cta)}</section>`;
const fmt = (x) =>
  x == null
    ? "—"
    : Number(x).toLocaleString("fr-FR", { maximumFractionDigits: 5 });
const date = (x) => new Date(x * 1000).toLocaleString("fr-FR");
const modal = $("dialog");
let me,
  project,
  state,
  page,
  poll,
  timer,
  signup = false,
  selected,
  parent,
  first,
  stamp = 0;
document.documentElement.classList.toggle(
  "dark",
  localStorage.theme === "dark",
);
function notice(msg) {
  if (modal.open) {
    modal.querySelector(".error").textContent = msg;
    return;
  }
  $("#toast").textContent = msg;
  $("#toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").hidden = true), 5500);
}
function show(title, body) {
  modal.innerHTML = `<div class="row"><h3>${title}</h3>${action("close", "Fermer", "x", "icon")}</div>${body}<div role="alert" class="error"></div>`;
  modal.showModal();
}
async function api(path, data) {
  const form = data instanceof FormData;
  const res = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "X-Nexora": "1",
      ...(form ? {} : { "Content-Type": "application/json" }),
    },
    body: form ? data : JSON.stringify(data),
  });
  if (res.status === 401 && path !== "auth") {
    me = null;
    modal.close();
    signin();
    throw Error("Connectez-vous pour continuer.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw Error(
      typeof err.detail === "string"
        ? err.detail
        : "Vérifiez les champs ou les autorisations (" + res.status + ").",
    );
  }
  return res.json();
}
const request = (url, data) => api(project.id + "/" + url, data);
function orbit() {
  const c = $("canvas");
  if (!c) return;
  const ctx = c.getContext("2d");
  let mx = 0,
    my = 0,
    dx = 0,
    dy = 0,
    last = -100;
  const fixed = matchMedia("(prefers-reduced-motion:reduce)").matches;
  c.parentNode.onpointermove = (e) => {
    const r = c.getBoundingClientRect();
    mx = (e.clientX - r.x) / r.width - 0.5;
    my = (e.clientY - r.y) / r.height - 0.5;
  };
  function draw(ms) {
    if (!c.isConnected) return;
    if (!fixed) requestAnimationFrame(draw);
    if (ms - last < 32) return;
    last = ms;
    const w = Math.round(c.clientWidth * Math.min(devicePixelRatio, 2)),
      h = Math.round(c.clientHeight * Math.min(devicePixelRatio, 2));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    const t = fixed ? 0 : ms * 0.00032;
    dx += (mx - dx) * 0.06;
    dy += (my - dy) * 0.06;
    const size = Math.min(w * 0.35, h * 0.399);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(size, size);
    ctx.rotate(-0.57 + dx * 0.17);
    const { sin, cos, PI } = Math;
    for (let i = 0; i < 180; i++) {
      const u = (i * PI) / 90,
        phase = u * 3 + t;
      const rad = 0.81 + 0.095 * sin(phase),
        z = 0.27 * sin(2 * u + t * 0.7);
      const tube = 0.294 + 0.07 * cos(phase) + 0.04 * sin(t);
      ctx.beginPath();
      for (let j = 0; j <= 60; j++) {
        const v = (j * PI) / 30;
        const r = rad + tube * cos(v);
        const x = r * cos(u),
          y = r * sin(u) * (0.68 + dy * 0.12) + (z + tube * sin(v)) * 0.75;
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `hsla(${239 + 32 * cos(u + t) - 26 * sin(2 * u)},${82 + 12 * sin(u)}%,${51 + 13 * sin(u + t) + 10 * cos(u)}%,.69)`;
      ctx.lineWidth = 0.0046;
      ctx.stroke();
    }
    ctx.restore();
  }
  draw(0);
}
function signin() {
  clearTimeout(poll);
  $("#app").innerHTML =
    `<div class="auth"><section class="art">${brand}<h1>Des données<br>aux <span>prédictions.</span></h1><canvas></canvas></section>
 <form id="auth" class="sign"><div class="tag">Studio AutoML</div><h1>${signup ? "Créer un compte" : "Bon retour"}</h1><p>${signup ? "Créez votre espace pour entraîner vos modèles." : "Connectez-vous à votre espace de travail."}</p>
 ${field("Adresse e-mail", "email", "email", 'required autocomplete="email" placeholder="vous@entreprise.fr"')}
 ${field("Mot de passe", "password", "password", 'required minlength="10" maxlength="200" placeholder="10 caractères minimum" autocomplete="' + (signup ? "new" : "current") + '-password"')}
 <button class="primary">${signup ? "Créer mon compte" : "Se connecter"} ${icon("arrow-right")}</button>
 ${action("signup", signup ? "Déjà inscrit ? Se connecter" : "Créer un compte", "arrow-up-right", "link")}</form></div>`;
  orbit();
}
async function init() {
  me = await api("me");
  project =
    me.projects.find((p) => p.id === localStorage.project) || me.projects[0];
  await render();
}
const isAdmin = () => project.role === "admin";
const canEdit = () => project.role !== "lecture";
const active = () => state.jobs.find((j) => j.id === state.active);
const fileFor = (id) => state.files.find((f) => f.id === id);
function projectForm() {
  return `<form id="create">${field("Nom du projet", "name", "text", 'required maxlength="65"')}<button class="primary">Créer le projet ${icon("plus")}</button></form>`;
}
async function render() {
  clearTimeout(poll);
  if (!me) return signin();
  const current = ++stamp;
  page = Number(location.hash.slice(1)) || 0;
  if (!pages[page]) page = 0;
  if (project) {
    const fresh = await request("state");
    if (current !== stamp) return;
    state = fresh;
  }
  const content = project
    ? await [
        home,
        files,
        experiments,
        models,
        deployment,
        monitor,
        settings,
        flows,
      ][page]()
    : `<div class="card"><div class="tag">Premiers pas</div><h1>Votre premier projet</h1><p>Un projet regroupe vos fichiers, vos expériences et votre API.</p>${projectForm()}</div>`;
  if (current !== stamp) return;
  $("#app").innerHTML =
    `<aside>${brand}<nav>${project ? pages.map(([name, k], i) => `${i === 0 ? "<small>Studio</small>" : i === 4 ? "<small>Production</small>" : ""}<a class="${i === page ? "active" : ""}" href="#${i}">${icon(k)}${name}</a>`).join("") : ""}</nav>
 <div class="account"><span class="avatar">${esc(me.email.slice(0, 2).toUpperCase())}</span><div>${esc(me.email)}<br>${esc(project?.role)}</div>${action("logout", "Déconnexion", "log-out", "icon")}</div></aside>
 <main><header><div class="flex">${icon("layers")}Mon espace ${icon("chevron-right")} ${pages[page][0]}</div>
 <div class="flex">${project ? `<select aria-label="Projet" id="projects">${me.projects.map((p) => opt(p.id, p.name, p.id === project.id)).join("")}</select>${action("new", "Nouveau projet", "plus", "icon")}` : ""}${action("theme", "Changer de thème", "moon", "icon")}</div></header><article>${content}</article></main>`;
  orbit();
  $("nav .active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (
    page === 2 &&
    project &&
    state.jobs.some((j) => ["running", "queued"].includes(j.state))
  )
    poll = setTimeout(refresh, 1500);
  if ($("#drop")) setupDrop();
  if (page === 7 && project) follow();
}
async function refresh() {
  try {
    const old = stamp;
    const fresh = await request("state");
    if (old !== stamp || !$("#history")) return;
    state = fresh;
    $("#history").innerHTML = historyList();
    if (state.jobs.some((j) => ["running", "queued"].includes(j.state)))
      poll = setTimeout(refresh, 1500);
  } catch (e) {
    notice(e.message);
  }
}
function home() {
  const ready = !!state.files.length;
  return `<section class="hero"><canvas></canvas><div class="tag">Studio AutoML</div><h1>Des données<br>aux <span>prédictions.</span></h1><p>${ready ? "Retrouvez vos expériences et comparez les performances de vos modèles." : "Importez votre CSV et laissez Nexora comparer les modèles adaptés à votre objectif."}</p>
 <a class="black" href="#${ready ? 2 : 1}">${ready ? "Mes expériences" : "Importer des données"} ${icon("arrow-up-right")}</a></section>
 <div class="row"><h2>${ready ? "Votre activité" : "Premiers pas"}</h2><small>${esc(project.name)}</small></div><div class="grid">${[
   [
     "Importer un CSV",
     "Contrôlez la qualité et la distribution des variables.",
     state.files.length + " fichiers",
     "#e7e2ff",
     "#5c44dd",
   ],
   [
     "Lancer une expérience",
     "Choisissez la cible et la métrique à optimiser.",
     state.jobs.length + " expériences",
     "#d4f6ef",
     "#007669",
   ],
   [
     "Comparer les modèles",
     "Explorez les scores et les facteurs de prédiction.",
     state.jobs.filter((j) => j.result).length + " modèles",
     "#ffe6d9",
     "#bc5228",
   ],
 ]
   .map(
     ([title, desc, count, bg, color], i) =>
       `<a class="card" style="--pastel:${bg};--accent:${color}" href="#${i + 1}"><div class="row">${bubble(pages[i + 1][1])}${icon("arrow-up-right")}</div><h3>${ready ? count : title}</h3><p>${desc}</p></a>`,
   )
   .join("")}</div>`;
}
function files() {
  return `<small>Bibliothèque</small><div class="row"><h1>Données</h1>${canEdit() ? action("cloud:csv", "Importer du cloud", "cloud-upload") : ""}</div>${canEdit() ? `<form id="upload"><label class="drop" id="drop">${icon("cloud-upload")}<h2>Déposez votre CSV ici</h2><p>UTF-8 · 20 Mo maximum · 20 à 100 000 lignes</p><input type="file" name="file" accept=".csv,text/csv" required></label></form>` : "<p>Accès en lecture seule</p>"}
 ${state.files
   .map(
     (f, i) =>
       `<section class="card"><div class="row"><h3>${esc(f.name)}</h3>${canEdit() ? action("use:" + f.id, "Configurer", "sliders-horizontal") : ""}</div><p>${fmt(f.profile.rows)} lignes · ${f.profile.columns.length} colonnes · ${f.profile.duplicates} doublons · ${f.hash.slice(0, 10)}</p><details ${i === 0 ? "open" : ""}><summary>Rapport de qualité</summary>${table(
         [
           "Variable",
           "Type",
           "Absences",
           "Distinctes",
           "Min",
           "Moyenne",
           "Max",
           "Distribution",
         ],
         f.profile.columns.map((c) => [
           esc(c.name),
           c.num ? "Nombre" : "Catégorie",
           fmt(c.missing),
           fmt(c.unique),
           fmt(c.low),
           fmt(c.mean),
           fmt(c.high),
           `<div class="hist">${c.hist?.map((v) => `<i title="${v}" style="height:${(100 * v) / Math.max(...c.hist)}%"></i>`).join("") || ""}</div>`,
         ]),
       )}</details></section>`,
   )
   .join("")}`;
}
function setupDrop() {
  const d = $("#drop"),
    input = d.querySelector("input");
  input.onchange = () => {
    if (input.files.length) $("#upload").requestSubmit();
  };
  d.ondragover = (e) => {
    e.preventDefault();
    d.classList.add("over");
  };
  d.ondragleave = () => d.classList.remove("over");
  d.ondrop = (e) => {
    e.preventDefault();
    input.files = e.dataTransfer.files;
    input.onchange();
  };
}

function experiments() {
  if (!state.files.length)
    return empty(
      "database",
      "Aucun fichier",
      "Importez des données avant de choisir une cible.",
      1,
      "Voir les données",
    );
  const f = fileFor(selected) || state.files[0];
  const past = state.jobs.find((j) => j.id === parent)?.config;
  const cols = f.profile.columns;
  return `<div class="tag">AutoML</div><h1>Expériences</h1>${
    canEdit()
      ? `<form class="card" id="train">
 <h3>${past ? "Réentraîner · " + parent.slice(0, 7) : "Nouvelle expérience"}</h3>
 <div class="grid">${choose("Fichier", "dataset", state.files.map((d) => opt(d.id, d.name + " · " + d.hash.slice(0, 6), d.id === f.id)).join(""))}
 ${choose("Variable cible", "target", opt("", "Choisir une colonne") + cols.map((c) => opt(c.name, c.name, c.name === past?.target)).join(""))}
 ${choose("Objectif et métrique", "metric", ["F1 macro", "Rappel équilibré", "MAE", "RMSE"].map((m, i) => opt(m, (i < 2 ? "Classification" : "Régression") + " · " + m, past?.metric === m)).join(""))}</div>
 <details><summary>Variables exclues et réglages Optuna</summary><p>Décochez pour inclure. Écartez les identifiants et toute information indisponible au moment de prédire.</p>
 <div class="grid">${cols.map((c, i) => `<label ${past?.target === c.name ? "hidden" : ""}><input name="exclude" value="${esc(c.name)}" type="checkbox" ${(past ? past.exclude.includes(c.name) : c.skip) ? "checked" : ""}>${esc(c.name)}</label>`).join("")}</div>
 <div class="grid">${field("Essais par famille", "trials", "number", `min="3" max="30" required value="${past?.trials || 4}"`)}${choose("Plis", "folds", opt(3, 3) + opt(5, 5, past?.folds === 5))}${field("Graine", "seed", "number", `required min="0" max="2147483647" value="${past?.seed ?? 42}"`)}</div>
 ${choose("Préférence de sélection", "penalty", opt(0, "Score moyen", !past?.penalty) + opt(0.5, "Équilibre · demi-écart-type", past?.penalty === 0.5) + opt(1, "Stabilité · un écart-type", past?.penalty === 1))}
 <p>Le mode stabilité pénalise les modèles dont les scores varient fortement entre les plis.</p></details>
 <label><input type="checkbox" required> Mes lignes sont indépendantes, sans groupes ni ordre temporel à préserver.</label>
 <button class="primary">Entraîner les modèles ${icon("play")}</button>${past ? action("reset", "Annuler", "x") : ""}</form>`
      : ""
  }
 <h2>Historique</h2><div id="history">${historyList()}</div>`;
}
function historyList() {
  return (
    state.jobs
      .map(
        (
          j,
        ) => `<section class="card"><div class="row"><b>${esc(originName(j))} → ${esc(j.config.target)}</b><span class="pill">${esc(j.step)}</span></div><p>${date(j.created)} · ${j.id.slice(0, 7)} · ${j.config.metric} ${j.config.parent ? "· " + (j.config.replay ? "Rejeu" : "Réentraînement") + " de " + j.config.parent.slice(0, 7) : ""}</p>
 ${action("flow:" + j.id, "Suivre le flow", "waypoints")} ${j.result ? action("view:" + j.id, "Voir le classement") : ["running", "queued"].includes(j.state) ? `<progress max="${1 + 5 * j.config.trials}" value="${j.n}"></progress>${j.n} / ${1 + 5 * j.config.trials} essais ${canEdit() ? action("cancel:" + j.id, "Annuler", "circle-stop") : ""}` : ""}</section>`,
      )
      .join("") || "<p>Aucune expérience lancée.</p>"
  );
}
function models() {
  return (
    (isAdmin()
      ? action("cloud:model", "Importer un modèle", "cloud-upload")
      : "") + modelDetail()
  );
}
function modelDetail() {
  const done = state.jobs.filter((j) => j.result);
  if (!done.length)
    return empty(
      "boxes",
      "Aucun modèle enregistré",
      "Les pipelines entraînés apparaîtront ici.",
      2,
      "Aller aux expériences",
    );
  const j = done.find((j) => j.id === selected) || done[0];
  const r = j.result,
    c = j.config;
  const ordered = [...r.schema].sort((a, b) => b.importance - a.importance);
  const top = Math.max(...ordered.map((f) => Math.abs(f.importance)), 0.000001);
  return `<div class="tag">Registre MLflow</div><h1>Modèles</h1>
 ${choose("Expérience", "version", done.map((x) => opt(x.id, originName(x) + " → " + x.config.target + " · " + x.id.slice(0, 7), x === j)).join(""))}
 <section class="card"><div class="row"><h2>${r.winner.family}</h2><span class="pill">${state.active === j.id ? "En service" : r.eligible ? "Déployable" : "Référence non dépassée"}</span></div>
 <p>${c.metric} · ${["MAE", "RMSE"].includes(c.metric) ? "Plus bas = meilleur" : "Plus haut = meilleur"} · ${r.train} lignes d’entraînement · ${r.test} lignes de test</p>
 <div class="grid"><div><small>Validation · ${c.folds} plis</small><h2>${fmt(r.winner.score)}</h2></div><div><small>Test réservé</small><h2>${fmt(r.score)}</h2></div></div>
 <div class="flex">${isAdmin() && r.eligible ? action("deploy:" + j.id, state.active === j.id ? "Renouveler la clé" : "Déployer", "rocket", "primary") : ""}
 ${isAdmin() ? `<a href="/api/${project.id}/models/${j.id}/export" download>Exporter .nexora</a>` : ""} ${canEdit() && j.dataset ? action("replay:" + j.id, "Rejouer", "rotate-ccw") + action("retrain:" + j.id, "Réentraîner", "git-fork") : ""}${action("export:" + j.id, "Rapport JSON", "file-spreadsheet")}</div></section>
 <div class="card"><h3>Influence des variables</h3><p>Perte moyenne de performance après trois permutations sur le test. Une valeur négative signale une amélioration après mélange. Ces associations ne prouvent pas une causalité.</p>
 ${ordered.map((f) => `<div class="row"><b>${esc(f.name)}</b>${fmt(f.importance)}</div><div class="bar"><i style="width:${(100 * Math.abs(f.importance)) / top}%;background:${f.importance < 0 ? "#ee9973" : "#7564eb"}"></i></div>`).join("")}</div>
 <div class="card"><h3>Classement des essais</h3><p>Utilité = score (opposé pour une erreur) − ${fmt(c.penalty || 0)} × écart-type.</p>${table(
   ["Famille", "Score", "Écart-type", "Utilité ↑", "Paramètres"],
   r.ranking.map((a) => [
     a.family,
     fmt(a.score),
     fmt(a.std),
     fmt(a.adjusted),
     esc(JSON.stringify(a.params)),
   ]),
 )}
 <details><summary>Diagnostic et traçabilité</summary>${
   r.details.matrix
     ? table(
         ["Réel / prédit", ...r.details.labels.map(esc)],
         r.details.matrix.map((row, i) => [esc(r.details.labels[i]), ...row]),
       )
     : "R² = " + fmt(r.details.r2)
 }<pre>${esc(JSON.stringify({ config: c, run: r.run, registry: r.registry, split: r.split }, null, 2))}</pre></details></div>`;
}
function deployment() {
  const j = active();
  if (!j)
    return empty(
      "rocket",
      "Aucun déploiement actif",
      "Sélectionnez un modèle qui dépasse la référence.",
      3,
      "Voir les modèles",
    );
  return `<div class="tag">API privée</div><h1>Déploiements</h1><section class="card"><div class="row"><h3>${j.result.winner.family} → ${esc(j.config.target)} · ${j.id.slice(0, 7)}</h3>${isAdmin() ? action("stop", "Arrêter", "circle-stop") : ""}</div>
 <details><summary>Accès API</summary><pre>POST ${esc(location.origin)}/api/${project.id}/predict
Authorization: Bearer &lt;clé&gt;
Content-Type: application/json

${esc(JSON.stringify({ inputs: Object.fromEntries(j.result.schema.map((f) => [f.name, f.num ? "nombre" : "texte"])) }, null, 2))}</pre></details></section>
 <h2>Studio de prédiction</h2><form id="predict" class="card"><p>Un champ vide sera imputé par le pipeline. Le mode scénario compare deux saisies sans les compter dans le suivi.</p><div class="grid">
 ${j.result.schema.map((f, i) => field(f.name, "f" + i, f.num ? "number" : "text", f.num ? 'step="any"' : `list="list${i}"`) + (f.num ? "" : `<datalist id="list${i}">${f.values.map((v) => opt(v, v)).join("")}</datalist>`)).join("")}</div>
 <button class="primary">Prédire ${icon("sparkles")}</button> <button value="scenario">Comparer un scénario ${icon("git-fork")}</button></form><div id="out" aria-live="polite"></div>`;
}
async function monitor() {
  if (!active())
    return empty(
      "activity",
      "Suivi disponible après activation",
      "Les prédictions alimenteront les mesures de latence et de dérive.",
      4,
      "Voir les déploiements",
    );
  const s = await request("monitor");
  return `<div class="row"><h1>Suivi</h1>${action("refresh", "Actualiser", "rotate-ccw")}</div><p>Version ${state.active.slice(0, 7)} · 1 000 derniers appels au maximum</p>
 <div class="grid">${[
   ["Appels", s.total],
   ["Erreurs", s.errors],
   ["Latence p95 (ms)", s.p95],
 ]
   .map(
     ([label, x]) =>
       `<div class="card"><small>${label}</small><h2>${fmt(x)}</h2></div>`,
   )
   .join("")}</div>
 <h2>Dérive des variables</h2><section class="card"><p>Le PSI compare les entrées aux données d’entraînement. Une alerte apparaît au-dessus de 0,25 sur deux fenêtres de 20 prédictions. Petit échantillon, à confirmer avant toute décision.</p>
 ${
   s.drift.length
     ? table(
         ["Variable", "Dernier PSI", "Précédent", "État"],
         s.drift.map((f) => [
           esc(f.name),
           ...f.scores.map(fmt),
           f.alert ? "À examiner" : "Stable",
         ]),
       )
     : "En attente de 40 prédictions réussies."
 }
 ${canEdit() ? action("retrain:" + state.active, "Préparer un réentraînement", "git-fork") : ""}</section>
 <h2>Derniers appels</h2>${table(
   ["Horodatage", "HTTP", "Durée (ms)"],
   s.logs.map((l) => [date(l.ts), l.status, fmt(l.ms)]),
 )}`;
}
function settings() {
  return `<small>Projet · ${esc(project.role)}</small><h1>${esc(project.name)}</h1>${action("new", "Nouveau projet", "plus", "primary")}
 ${
   isAdmin()
     ? `<h2>Accès au projet</h2><form id="share" class="card">${table(
         ["Compte", "Rôle"],
         state.members.map((m) => [esc(m.email), m.role]),
       )}
 ${field("Compte existant", "email", "email", "required")}${choose("Accès", "role", ["lecture", "édition", "retirer"].map((v) => opt(v, v)).join(""))}<button class="primary">Appliquer</button></form><h2>Journal du projet</h2>${table(
   ["Date", "Compte", "Action"],
   state.audit.map((a) => [date(a.ts), esc(a.email), esc(a.action)]),
 )}`
     : "<p>Contactez le propriétaire pour modifier les accès.</p>"
 }`;
}

function go(i) {
  if (page === i) return render();
  location.hash = i;
}
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-act]");
  if (!button) return;
  const [act, id] = button.dataset.act.split(":");
  button.disabled = true;
  try {
    switch (act) {
      case "cloud":
        cloudDialog(id);
        break;
      case "flow":
        focusedRun = id;
        chosenStage = null;
        await go(7);
        break;
      case "stage":
        chosenStage = Number(id);
        await follow();
        break;
      case "retry": {
        const j = state.jobs.find((x) => x.id === id);
        focusedRun = (await request("jobs", j.config)).id;
        chosenStage = null;
        await render();
        break;
      }
      case "theme":
        localStorage.theme = document.documentElement.classList.toggle("dark")
          ? "dark"
          : "light";
        break;
      case "close":
        modal.close();
        break;
      case "new":
        show("Créer un projet", projectForm());
        break;
      case "signup":
        signup = !signup;
        signin();
        break;
      case "logout":
        await api("logout", {});
        localStorage.removeItem("project");
        location.replace("/");
        break;
      case "use":
      case "view":
        selected = id;
        parent = null;
        await go(act === "use" ? 2 : 3);
        break;
      case "reset":
        parent = null;
        await render();
        break;
      case "retrain":
        parent = id;
        selected = state.jobs.find((j) => j.id === id).dataset;
        await go(2);
        break;
      case "replay":
        await request("jobs", {
          ...state.jobs.find((j) => j.id === id).config,
          parent: id,
          replay: true,
        });
        parent = null;
        await go(2);
        break;
      case "cancel":
        await request("cancel/" + id, {});
        await render();
        break;
      case "refresh":
        await render();
        break;
      case "deploy":
      case "stop":
        show(
          "Confirmer la modification",
          `<p>${act === "stop" ? "Le service sera arrêté." : "Cette version remplacera le service actif."} La clé précédente sera invalidée.</p>${action("activate:" + (id || "stop"), "Confirmer", "check", "primary")}`,
        );
        break;
      case "activate": {
        const r = await request("deploy/" + id, {});
        modal.close();
        await go(4);
        if (r.token)
          show(
            "Votre clé API",
            `<p>Copiez cette clé maintenant. Elle ne sera plus affichée.</p><pre>${esc(r.token)}</pre>`,
          );
        break;
      }
      case "export": {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob(
            [
              JSON.stringify(
                state.jobs.find((j) => j.id === id),
                null,
                2,
              ),
            ],
            { type: "application/json" },
          ),
        );
        a.download = "nexora-" + id + ".json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        break;
      }
    }
  } catch (err) {
    notice(err.message);
  } finally {
    button.disabled = false;
  }
});
document.addEventListener("change", async (e) => {
  const el = e.target;
  try {
    if (el.name === "flowId") {
      focusedRun = el.value;
      chosenStage = null;
      await render();
      return;
    }
    if (el.id === "projects") {
      localStorage.project = el.value;
      parent = selected = first = null;
      await init();
    }
    if (el.name === "dataset" || el.name === "version") {
      selected = el.value;
      await render();
    }
    if (el.name === "target") {
      const c = (fileFor(selected) || state.files[0]).profile.columns.find(
        (c) => c.name === el.value,
      );
      if (c)
        el.form.elements.metric.value =
          c.num && c.unique > 12 ? "MAE" : "F1 macro";
      document
        .querySelectorAll("[name=exclude]")
        .forEach(
          (input) => (input.parentNode.hidden = input.value === el.value),
        );
    }
  } catch (err) {
    notice(err.message);
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target,
    fd = new FormData(f),
    v = Object.fromEntries(fd);
  const btn = e.submitter;
  if (btn) btn.disabled = true;
  try {
    switch (f.id) {
      case "auth":
        await api("auth", { ...v, register: signup });
        await init();
        break;
      case "create":
        localStorage.project = (await api("projects", v)).id;
        modal.close();
        parent = null;
        await init();
        break;
      case "share":
        await request("members", v);
        await render();
        break;
      case "cloud":
      case "restore": {
        const model = f.id === "restore" || cloudKind === "model";
        const result =
          f.id === "restore"
            ? await request("models/import", fd)
            : await request("cloud", { ...v, kind: cloudKind });
        modal.close();
        selected = result.id;
        parent = null;
        await go(model ? 3 : 1);
        notice(model ? "Modèle restauré · activation manuelle" : "CSV importé");
        break;
      }
      case "upload":
        selected = (await request("files", fd)).id;
        parent = null;
        await render();
        break;
      case "train":
        focusedRun = (
          await request("jobs", {
            ...v,
            folds: Number(v.folds),
            exclude: fd.getAll("exclude").filter((k) => k !== v.target),
            parent: parent || null,
          })
        ).id;
        parent = null;
        chosenStage = null;
        await go(7);
        break;
      case "predict": {
        const j = active(),
          scenario = btn?.value === "scenario";
        const inputs = Object.fromEntries(
          j.result.schema.map((c, i) => [c.name, v["f" + i] || null]),
        );
        const result = await request("predict", {
          inputs,
          scenario,
          explain: true,
        });
        const card = (r, label) =>
          `<div class="card"><small>${label}</small><h2>${esc(r.prediction)}</h2>${Object.entries(
            r.probabilities,
          )
            .map(
              ([k, x]) =>
                `<b>${esc(k)} · ${fmt(x * 100)} %</b><div class="bar"><i style="width:${x * 100}%"></i></div>`,
            )
            .join("")}</div>`;
        let html = card(
          result,
          scenario ? "Scénario A · modifiez puis comparez" : "Prédiction",
        );
        if (scenario && first?.version === result.version) {
          const changes = Object.keys(inputs).filter(
            (k) => inputs[k] !== first.inputs[k],
          );
          html =
            card(first, "Scénario A") +
            card(result, "Scénario B") +
            `<section class="card"><h3>Variables modifiées</h3>${changes.map((k) => `<p>${esc(k)} · ${esc(first.inputs[k])} → ${esc(inputs[k])}</p>`).join("") || "Aucune"}</section>`;
          first = null;
        } else first = scenario ? { ...result, inputs } : null;
        $("#out").innerHTML =
          '<h2>Résultat</h2><div class="grid">' + html + "</div>";
        $("#out").innerHTML +=
          `<h2>Sensibilité locale</h2><section class="card"><p>Pour la dernière saisie, différence ${Object.keys(result.probabilities).length ? "de probabilité de la classe prédite" : "de prédiction"} par rapport au remplacement d’une seule variable par sa médiane ou son mode. Les écarts ne s’additionnent pas.</p>${table(
            ["Variable", "Écart"],
            result.effects.map((f) => [esc(f.name), fmt(f.delta)]),
          )}</section>`;
        $("#out").scrollIntoView({ block: "nearest" });
        break;
      }
    }
  } catch (err) {
    notice(err.message);
    if (f.id === "upload") f.reset();
  } finally {
    if (btn) btn.disabled = false;
  }
});
window.onhashchange = () => {
  first = null;
  window.scrollTo(0, 0);
  render().catch((e) => notice(e.message));
};
init().catch((e) => {
  if (!me) signin();
  else notice(e.message);
});
