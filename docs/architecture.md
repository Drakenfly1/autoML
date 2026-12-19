# Architecture cible

Le dépôt initial ne contenait aucun commit. On peut donc isoler dès le départ les dépendances scientifiques du serveur HTTP. Le MVP utilise un monorepo, une API modulaire et des processus séparés pour les tâches longues et les prédictions. Une transaction SQL suffit pour modifier un projet. Un entraînement saturant le CPU ne doit pas bloquer une connexion.

## Cas d’utilisation

```mermaid
flowchart LR
 Admin[Administration] --> A([Gérer les membres et les rôles])
 DE[Data engineer] --> B([Importer et contrôler une version])
 DS[Data scientist] --> C([Comparer et expliquer les candidats])
 C --> B
 ML[ML engineer] --> D([Publier ou restaurer une version])
 ML --> E([Examiner une alerte et relancer])
 Analyste --> F([Interroger une version active])
 Lecteur --> G([Consulter un rapport autorisé])
```

## Composants

```mermaid
flowchart TB
 UI[Next.js et TypeScript] -->|REST et SSE| API[FastAPI]
 API --> PG[(PostgreSQL)]
 API --> S[(MinIO privé)]
 PG --> O[Relais outbox]
 O --> Q[RabbitMQ]
 Q --> W[Worker profilage et AutoML]
 W --> S
 W --> PG
 W --> R[MLflow Tracking et Registry]
 R --> S
 R --> PG
 API --> I[Inférence]
 I --> R
 I --> M[Monitoring]
 M --> PG
 M --> Q
```

Dans apps/web, Tailwind et shadcn/ui portent les composants accessibles, TanStack Query gère les requêtes et ECharts les graphiques. Dans apps/api, Pydantic valide les entrées, SQLAlchemy et Alembic gèrent les transactions et migrations. Les cas d’usage dépendent d’interfaces de stockage, de registre et de file. Les implémentations externes sont injectées. Les packages de qualité, transformation, AutoML, évaluation et explication ignorent HTTP. Les services training-worker, inference et monitoring partagent les schémas versionnés.

## Classes et modèle relationnel

```mermaid
classDiagram
 Organization "1" --> "*" Membership
 User "1" --> "*" Membership
 Organization "1" --> "*" Workspace
 Workspace "1" --> "*" Project
 Project "1" --> "*" Dataset
 Dataset "1" *-- "*" DatasetVersion
 DatasetVersion "1" --> "*" Experiment
 Experiment "1" *-- "*" Trial
 Trial "1" --> "0..1" ModelVersion
 Model "1" *-- "*" ModelVersion
 ModelVersion "1" --> "*" Deployment
 Deployment "1" --> "*" Window
 Window "1" --> "*" Alert
 Alert "0..1" --> "*" Retraining
 Retraining --> Experiment
```

Chaque table possède une clé UUID et created_at UTC. Chaque enfant métier référence son parent par (org_id, parent_id), avec contrainte unique correspondante côté parent. Toutes les tables métier portent org_id. Les utilisateurs sont globaux. Les noms ci-dessous précisent les autres attributs obligatoires sauf indication contraire.

| Relation | Champs et contraintes |
|---|---|
| User, Organization, Membership | email normalisé unique, password_hash Argon2id · nom · user_id, rôle, unicité par organisation et utilisateur |
| Workspace, Project, Dataset | nom unique dans le parent, owner_id |
| DatasetVersion | numéro unique par dataset, URI privée, SHA-256, schéma JSON, taille, statut, rapport optionnel |
| FeaturePipeline | project_id, version, spécification JSON immuable, empreinte |
| Experiment | pipeline_id, dataset_version_id, cible, tâche, métrique, budget, seed, partition_uri, image_digest, état |
| Trial | numéro unique par expérience, famille, paramètres, scores par pli, durée, run_id MLflow unique, état, erreur optionnelle |
| Model, ModelVersion | project_id et nom · trial_id, version unique par modèle, URI registre, signature, empreinte, rapport, statut |
| Deployment | project_id, alias, model_version_id, révision, approbateur, état. Un seul actif par projet et alias |
| Window, Alert | deployment_id, début, fin, requêtes, erreurs, histogrammes, latence p95 · window_id, règle, seuil, état |
| Retraining | parent_version_id, alert_id facultatif, nouvelle expérience, demandeur, approbateur facultatif |
| AuditLog, Outbox | acteur, action, ressource, trace_id · type, clé idempotente unique, contenu, date de livraison facultative |

Les profils et explications volumineux sont des objets chiffrés référencés par URI. MLflow utilise une base logique et un compte dédiés. PostgreSQL fait autorité pour les droits et l’alias actif, MLflow pour les artefacts. Un rapprochement périodique signale toute version orpheline.

## Séquence d’entraînement et de publication

```mermaid
sequenceDiagram
 actor S as Scientifique
 participant A as API
 participant B as SQL
 participant Q as Relais et file
 participant W as Worker
 participant R as MLflow
 actor E as Ingénieur
 participant I as Inférence
 S->>A: Démarrer avec clé idempotente
 A->>B: Transaction expérience et outbox
 A-->>S: 202 et identifiant
 Q->>B: Lire événement validé
 Q->>W: Livrer identifiant et organisation
 W->>B: Réserver le travail avec bail
 loop Essais et plis
 W->>R: Paramètres et métriques
 W->>B: Progression ou erreur
 A-->>S: Événement SSE
 end
 W->>R: Pipeline gagnant et signature
 W->>B: Version candidate
 E->>A: Approuver la version
 A->>I: Charger et vérifier le candidat
 alt Test de disponibilité réussi
 A->>B: Basculer alias et auditer
 else Échec
 A-->>E: Conserver la version précédente
 end
```

États des tâches : queued → running → succeeded, failed ou cancelled. Un doublon déjà terminé est acquitté sans recalcul. Renouveler le bail pendant le calcul, vérifier l’annulation entre plis, limiter les reprises transitoires à trois puis isoler le message. Une annulation interdit l’enregistrement du candidat. La restauration recharge la révision précédente avec les mêmes contrôles.

## Déploiement et frontières de confiance

```mermaid
flowchart LR
 U[Navigateur ou client] -->|HTTPS| N[Nginx]
 subgraph Compose
 N --> Web[Web]
 N --> API[API]
 API --> I[Inférence privée]
 API --> D[(SQL et objets)]
 API --> MQ[Relais et RabbitMQ]
 MQ --> W[Workers CPU limités]
 W --> D
 W --> ML[MLflow interne]
 I --> ML
 I --> T[Collecteur OpenTelemetry]
 T --> P[Prometheus et Grafana]
 end
 D --> V[Sauvegarde chiffrée]
```

Seul Nginx est exposé. Sessions opaques révocables en cookie Secure, HttpOnly et SameSite, contrôle CSRF, limitation des tentatives et rotation des clés de service par déploiement. L’API résout l’organisation via l’adhésion, applique les permissions puis fixe le contexte SQL local à la transaction. RLS forcée avec compte sans privilège de contournement. Même contrôle dans les workers, les flux SSE et pour les chemins d’objets. Aucune URL permanente publique. Les artefacts proviennent exclusivement du registre interne avec signature vérifiée avant chargement.

Journaliser les actions sensibles sans lignes brutes. Définir rétention, droit à l’effacement et région de stockage avec chaque organisation avant production. Tester restauration SQL et objets ensemble. Alerter sur profondeur de file, échecs, latence et versions indisponibles. Aucun identifiant personnel dans les labels de métriques.

## Extension Big Data

Conserver dans MinIO le CSV brut immuable (bronze), puis les données typées et contrôlées en Parquet (silver). Créer des variables versionnées avec date de disponibilité (gold). Les statistiques apprises restent propres aux plis. Conserver le lien source → transformation → partition → modèle. Au-delà du traitement sur un nœud, ajouter Delta Lake pour les instantanés, Spark pour les jointures et Ray pour répartir les essais. Airflow orchestrera les dépendances planifiées. Kubernetes séparera les quotas CPU et GPU. Redis sera réservé à un besoin de cache mesuré. Aucune de ces extensions n’est requise pour le premier CSV.
