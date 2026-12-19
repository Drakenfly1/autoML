# Parcours et méthode scientifique

## Décision produit

Le MVP traite les tableaux CSV supervisés, en classification binaire ou multiclasse et en régression à une seule cible. Les données doivent pouvoir être traitées sur un nœud et les lignes doivent être indépendantes. Le premier déploiement est une API privée hébergée par Nexora. La publication exige une décision humaine. Le score seul ne justifie jamais une mise en production.

## Écrans et actions prévus

| Étape | Décision et retour de l’interface |
|---|---|
| Compte | Créer ou rejoindre une organisation, choisir un espace et créer un projet. Afficher le rôle actif et masquer les actions interdites. |
| Accueil | Proposer un premier import si le projet est vide. Ensuite afficher les expériences et alertes issues du serveur, avec date de rafraîchissement. |
| Données | Importer, confirmer encodage, séparateur et types. Afficher progression, erreurs avec numéros de ligne, distribution, quantiles, doublons, cardinalité et valeurs manquantes. Une correction crée une version. |
| Expériences | Suivre six étapes : version, cible et tâche, validation, familles, budget et métrique, synthèse et lancement. Montrer les essais terminés, les erreurs et l’annulation. |
| Modèles | Trier par validation, afficher dispersion, coût et écart à la référence. Ouvrir la fiche du gagnant, ses explications et ses limites. |
| Déploiements | Comparer les signatures, approuver, vérifier la disponibilité puis basculer. Générer un formulaire à partir des variables requises et proposer le contrat API. |
| Suivi | Filtrer erreurs et latence par version. Ouvrir une alerte, choisir une nouvelle version des données, relancer, comparer et approuver séparément. |

La maquette montre la navigation et les états vides des six vues principales. Pour la suite, prévoir une interface claire et sombre, Inter et JetBrains Mono, un fond clair #F8FAFC et un fond sombre #0B1120. Réserver l’indigo aux actions et le cyan aux accents. Contraste WCAG AA, focus visible, messages d’erreur reliés aux champs, alternatives tabulaires aux graphiques. Les transitions de contenu doivent rester courtes et respecter prefers-reduced-motion. En cas d’échec réseau, conserver la saisie et offrir une reprise sans doublon. Distinguer chargement, absence de résultat et erreur.

## Protocole de comparaison

1. **Cadrer.** Proposer la classification pour une cible catégorielle et la régression pour une mesure continue. Demander confirmation pour les entiers ambigus. Interdire une cible constante. Signaler les identifiants, variables postérieures au résultat et doublons. Faire confirmer la date de disponibilité des variables. Si plusieurs lignes représentent la même entité ou si l’ordre temporel compte, bloquer la validation aléatoire et reporter vers un protocole adapté.
2. **Geler le test.** Réserver 20 % des lignes une seule fois avant toute sélection de variables, avec stratification en classification. Garder les indices et la graine. Les diagnostics descriptifs globaux ne pilotent pas les transformations apprises. Utiliser cinq plis sur le reste, réduire à trois si nécessaire et refuser si une classe est trop rare pour les partitions. Les cibles absentes sont exclues avec un décompte explicite.
3. **Transformer.** Dans chaque pli, ajuster uniquement sur l’entraînement une Pipeline scikit-learn avec ColumnTransformer. Médiane et indicateur d’absence pour les nombres, standardisation pour modèles linéaires et voisins, catégorie manquante explicite et one-hot tolérant les catégories inconnues. Plafonner la cardinalité et estimer la mémoire avant densification. Dériver mois et jour de semaine des dates autorisées. Sauvegarder la chaîne entière.
4. **Mesurer le gain.** DummyClassifier majoritaire ou DummyRegressor médian pour MAE et moyen pour RMSE. Comparer cinq familles sur les mêmes plis. Régression logistique ou Ridge pour les relations linéaires, arbre CART pour les seuils, forêt aléatoire pour réduire la variance par agrégation, gradient boosting pour corriger progressivement les erreurs et k plus proches voisins pour la similarité locale. Ajuster respectivement régularisation, profondeur, nombre d’arbres et taille des feuilles, taux d’apprentissage et itérations, puis k et pondération. Borner k à la taille du plus petit pli d’apprentissage.
5. **Optimiser.** Une étude Optuna TPE par famille, avec budget d’essais, plafond de temps global et allocations initiales équitables. Après exploration initiale, TPE estime les densités des paramètres des bons essais et des autres. Un rapport élevé entre ces densités guide la recherche bayésienne. Conserver les essais interrompus et leurs motifs. Un budget épuisé avant cinq familles donne une comparaison partielle explicitement identifiée.
6. **Choisir.** Maximiser le F1 macro, moyenne des F1 de classe où F1 = 2TP / (2TP + FP + FN), ou la balanced accuracy, moyenne des rappels. En régression minimiser MAE = moyenne des erreurs absolues ou RMSE = racine de la moyenne des erreurs au carré, plus sensible aux grands écarts. Comparer la moyenne des plis sous les plafonds de latence p95 et de taille choisis. Départager à score égal par latence puis taille. Documenter matériel et taille des lots. Si aucun candidat admissible ne bat la référence, ne rien promouvoir.
7. **Évaluer une fois.** Réajuster sur le développement et évaluer une fois sur le test réservé. Rapporter matrice de confusion et rappel par classe ou distribution des résidus et R² si défini. Ne pas réutiliser le test pour modifier les réglages. En cas de nouvelle sélection, prévoir un nouveau test indépendant.
8. **Expliquer.** Mesurer sur validation la perte de score après permutation répétée de chaque colonne brute. Les variables corrélées peuvent se partager l’importance. Pour une prédiction, utiliser TreeSHAP si compatible, sinon des contributions par permutation avec référence issue de l’entraînement. Regrouper les variables encodées et indiquer la sortie expliquée, son unité et la valeur de référence. Une contribution n’établit aucune causalité.
9. **Reproduire.** Archiver dans MLflow la signature d’entrée, la version des données, le hash des partitions, les paramètres, les graines, les versions logicielles et matérielles, le commit et le pipeline. La fiche modèle décrit usage autorisé, population, mesures par sous-groupe si consenties, limites et responsable. Rejouer les paramètres enregistrés sans relancer la recherche adaptative.

## Risques opérationnels

| Risque | Mesure et signal de contrôle |
|---|---|
| Fuite de cible ou interorganisation | Colonnes exclues avant ajustement, tests sur catégories inédites, refus croisés sur objets et tâches |
| CSV trop volumineux ou malformé | Quotas par organisation, lecture par blocs, rejet motivé avant allocation et nettoyage des imports incomplets |
| Surapprentissage du classement | Plis identiques, dispersion affichée et test scellé. Refuser les validations temporelles déguisées |
| Écart entre entraînement et production | Comparer hors ligne et API sur les mêmes entrées, y compris valeurs absentes et catégories inconnues |
| Données sensibles dans les traces | Conserver identifiants techniques, latences et agrégats. Exclure valeurs brutes et secrets |
| Dérive sans vérité terrain | Comparer les histogrammes aux bornes figées à l’entraînement avec PSI = somme de (p − q) × ln(p/q), après lissage et normalisation. Définir seuil, effectif minimal et deux fenêtres consécutives par variable. Une alerte de distribution ne prouve pas une baisse de performance |
| Réentraînement hasardeux | Attendre des labels contrôlés, comparer au modèle actif sur le même nouveau test et exiger une nouvelle approbation |
