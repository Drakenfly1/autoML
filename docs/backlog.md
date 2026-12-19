# Plan de livraison et recette

La phase 0 s’achève par la revue de la maquette, des droits, du protocole et des contrats. Le développement attend cette validation. Les phases 1 à 6 couvrent le MVP. Proposition de sprints de deux semaines, à recalibrer selon les ressources. Chaque ligne dépend de la précédente. Les numéros reprennent les critères du cahier des charges.

| Sprint | Histoire prioritaire | Preuve exigée avant clôture |
|---|---|---|
| 1 · Fondations | En tant qu’administrateur, créer un espace de travail privé | 1. Inscription, connexion et création de projet depuis une installation Compose vierge. Vérifier refus entre deux organisations, révocation et journal d’audit. |
| 2 · Données | En tant que data engineer, comprendre les défauts d’un CSV | 2–3. Import versionné, statistiques et qualité vérifiées indépendamment. Tester séparateur, fichier invalide, doublons, quotas et reprise. |
| 3 · AutoML | En tant que scientifique, définir une cible et comparer les familles | 4–6. Exécuter classification et régression, chacune avec baseline et cinq familles. Vérifier qu’une catégorie présente uniquement dans le test est absente de l’encodeur ajusté. |
| 4 · Recherche | En tant que scientifique, comparer à budget fixé | 7–9. Traces Optuna, métriques recalculables, ordre de classement vérifié dans les deux sens. Tester annulation, panne et doublon de message. |
| 5 · Explication | En tant qu’analyste, comprendre la décision | 10. Importance globale et explication locale sur une version précise. Vérifier l’additivité dans l’unité annoncée pour les méthodes additives. |
| 6 · Production | En tant que ML engineer, publier le pipeline et le restaurer | 11–13. Recharger la version MLflow, prédire depuis formulaire et API, comparer au pipeline hors ligne. Exiger mêmes classes et écart numérique inférieur à la tolérance documentée. Tester retour arrière. |
| 7 · Surveillance | En tant qu’exploitant, repérer les anomalies | 14–15. Rapprocher journaux et compteurs d’inférence. En test isolé, décaler une distribution puis vérifier l’alerte après deux fenêtres et son absence sous le seuil. |
| 8 · Reproductibilité | En tant que responsable, maîtriser une nouvelle version | 16–17. Relancer sur données approuvées sans promotion automatique. Rejouer une expérience à partitions et paramètres constants et comparer les métriques dans la tolérance déclarée. |

## Conditions communes

- En CI, vérifier types, tests unitaires, migrations, intégration SQL, stockage et file, tests API et navigation clavier. Bloquer la fusion si une permission, une séparation de données ou la parité d’inférence régresse.
- Pour chaque module, documenter décisions scientifiques, commandes, fichiers, versions verrouillées, limites, résultats et capture vérifiée. Conserver les données utilisateur hors Git. Les tests contrôlés ne doivent jamais alimenter l’interface de production.
- Avant ouverture à des clients, tester charge, quotas, restauration, suppression des données, signature des artefacts et rotation des secrets. Mesurer les objectifs de service sur le matériel retenu avant d’annoncer des garanties.

## Après le MVP

| Priorité | Extension | Condition de passage |
|---|---|---|
| P1 · Phase 7 | Connecteurs SQL et objets, Parquet, traitement distribué et Lakehouse | Même résultat sur une partition locale et distribuée, reprise sans doublon |
| P1 · Phase 8 | Groupes, séries temporelles, clustering, anomalies, batch, scénarios et équité | Protocole et métrique spécifiques validés pour chaque tâche |
| P2 · Phase 8 | Deep learning, éditeur React Flow et Copilot | Quotas GPU, validation du graphe, accès aux seules ressources autorisées et confirmation des actions |
| P1 · Phase 9 | SSO, MFA, gouvernance renforcée et déploiement multi-nœud | Audit de sécurité, tests de reprise et preuve d’isolation sous charge |

## Points à valider

Autoriser le démarrage avec un CSV UTF-8 par expérience, données indépendantes, validation à cinq plis par défaut, API privée et promotion manuelle. Les seuils métier et les politiques de conservation devront être propres à chaque organisation.
