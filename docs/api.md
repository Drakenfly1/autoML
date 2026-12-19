# Contrats HTTP proposés

Préfixe `/api/v1`. JSON UTF-8 sauf mention contraire. Les chemins avec {id} utilisent des UUID. Dates UTC ISO 8601. Les noms suivis de ? sont facultatifs. Les corps refusent les propriétés inconnues. Spécification OpenAPI générée à partir de Pydantic en phase 1.

**Permissions.** M = membre du projet, L = lecture des rapports, D = gestion des données, S = expérimentation, E = exploitation ML, P = prédiction, A = administration de l’organisation. Le lecteur a L, l’analyste L/P, le data engineer L/D, le data scientist L/S/P, le ML engineer L/E/S/P. A cumule les permissions dans son organisation. Le superadministrateur gère les organisations sans accès implicite aux données. Les clés d’inférence n’accordent que P sur un déploiement.

**Conventions.** R = {id, created_at}, J = {job_id, state, events_url}. Une liste [T] renvoie {items:T[], next_cursor?:string} avec paramètres cursor et limit (1 à 100, défaut 25), tri stable par date et identifiant. Les mutations asynchrones exigent Idempotency-Key, liée au membre, au chemin et au hash du corps. Un rejeu identique renvoie le même travail. Les tâches longues renvoient 202 et sont observables via SSE.

| Méthode et chemin | Entrée | Succès et corps | Droit |
|---|---|---|---|
| POST /auth/register | email, password, organization_name | 201 R + organization_id | public |
| POST /auth/login | email, password | 200 user_id, csrf_token et cookie | public |
| POST /auth/logout | aucune | 204 | session |
| GET /organizations | aucune | 200 [R + name, role] | session |
| POST /organizations/{id}/members | user_id, role | 201 R + role | A |
| POST /workspaces | organization_id, name | 201 R + name | A |
| POST /projects | workspace_id, name | 201 R + name | A |
| GET /projects | workspace_id | 200 [R + name] | M |
| POST /datasets | multipart project_id, name, file CSV, delimiter? | 202 J + dataset_id, version_id | D |
| POST /datasets/{id}/versions | multipart file CSV | 202 J + version_id | D |
| GET /datasets/{id}/versions | aucune | 200 [R + number, sha256, state] | L |
| GET /datasets/{id}/profile | version_id | 200 rows, columns[{name,type,missing,distinct,quantiles?}] | L |
| GET /datasets/{id}/quality | version_id | 200 duplicates, issues[{column,code,count}] | L |
| GET /analytics | version_id, column | 200 bins[{label,count}] | L |
| POST /feature-pipelines | project_id, columns[], transforms[] | 201 R + digest | S |
| POST /experiments | configuration ci-dessous | 201 R + state | S |
| POST /experiments/{id}/start | aucune | 202 J | S |
| POST /experiments/{id}/cancel | aucune | 202 J | S |
| GET /jobs/{id}/events | Last-Event-ID facultatif | 200 text/event-stream, id, state, progress, error? | propriétaire ou A |
| GET /experiments/{id}/trials | state? | 200 [R + family, params, scores, state] | L |
| GET /experiments/{id}/leaderboard | aucune | 200 [rank, trial_id, mean, std, p95_ms, bytes, eligible] | L |
| POST /models | winning_trial_id, name | 202 J + model_id | S |
| GET /models/{id}/versions | aucune | 200 [R + number, signature, stage, metrics] | L |
| GET /models/{id}/explanations | version_id | 200 method, features[{name,importance}] | L |
| POST /deployments | version_id, alias, expected_revision | 202 J + deployment_id | E |
| POST /deployments/{id}/predict | inputs, explain? | 200 request_id, version_id, prediction, probabilities?, contributions? | P |
| GET /deployments/{id}/monitoring | from, to | 200 [timestamp, count, errors, p95_ms] | L |
| GET /deployments/{id}/drift | from, to | 200 [column, psi, threshold, state] | L |
| POST /retraining | deployment_id, dataset_version_id, reason, alert_id? | 202 J + experiment_id | E |
| GET /alerts | project_id | 200 [R + rule, state, window_id] | L |
| GET /notifications | aucune | 200 [R + message, read] | session personnelle |
| GET /audit-logs | organization_id, from, to | 200 [R + actor_id, resource_id, action, trace_id] | A |
| POST /pipelines (extension DAG) | project_id, nodes[], edges[] | 201 R + revision | S |

**Configuration.** dataset_version_id et pipeline_id doivent appartenir au même projet. target est un nom de colonne exclu des entrées. task vaut classification ou regression. metric vaut f1_macro ou balanced_accuracy pour la première, mae ou rmse pour la seconde. seed est un entier, folds vaut 3 ou 5, trials_per_family et timeout_seconds sont des entiers positifs soumis aux quotas. max_p95_ms et max_bytes sont facultatifs et positifs. Une relance réutilise la configuration immuable avec un nouvel identifiant.

**Inférence.** inputs est un objet dont les clés, types et nullabilités suivent la signature enregistrée. La cible est interdite. prediction est une classe ou un nombre fini. probabilities est une table classe → probabilité si disponible. contributions contient une référence, une unité et une table variable → contribution. Une restauration réutilise POST /deployments avec la version antérieure et la révision active attendue.

**Erreurs communes.** application/problem+json avec status, code, title, detail expurgé, trace_id et fields facultatif. 400 pour syntaxe, 401 pour session absente, 403 pour permission insuffisante, 404 pour ressource absente ou hors organisation, 409 pour conflit de révision, état ou idempotence, 413 pour quota de taille, 415 pour format, 422 pour schéma ou protocole invalide, 429 avec Retry-After pour débit, 503 pour service indisponible. Après un 202, les erreurs métier sont portées par l’événement terminal failed avec le même code métier. Aucun détail de pile côté client.
