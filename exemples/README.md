# Tester Nexora

Ces trois CSV synthétiques sont indépendants et comportent chacun 300 lignes. Ils servent à tester le parcours et ne sont jamais chargés automatiquement. Pour télécharger un CSV dans GitHub, ouvrir le fichier puis cliquer sur **Download raw file**.

| Fichier | Variable cible | Objectif et métrique |
|---|---|---|
| [clients.csv](clients.csv) | resiliation | Classification · F1 macro |
| [colis.csv](colis.csv) | delai | Classification · F1 macro |
| [maisons.csv](maisons.csv) | prix_eur | Régression · MAE |

Dans **Données**, importer un seul CSV puis choisir **Configurer**. Sélectionner la cible et vérifier la métrique. Conserver toutes les autres colonnes, quatre essais par famille, trois plis et la graine 42. Pour ces exemples, cocher la confirmation sur les lignes indépendantes puis sélectionner **Entraîner les modèles**. Dans **Historique**, attendre la fin du calcul puis ouvrir le classement.

Pour un autre fichier, la classification requiert de 2 à 50 classes et au moins 7 lignes distinctes par classe. Pour une mesure numérique continue, utiliser la régression. Un identifiant unique ou un texte différent à chaque ligne ne convient pas comme cible de classification.
