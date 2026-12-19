# Flows et imports cloud

## Lire une exécution

Lancer un entraînement dans Expériences. Le studio ouvre Flows sur cette exécution. Pour retrouver un ancien calcul, utiliser le sélecteur ou **Suivre le flow** dans l’historique.

Le diagramme utilise le moteur graphique officiel [@prefecthq/graphs 3.0.11](https://www.npmjs.com/package/@prefecthq/graphs/v/3.0.11), servi localement. Les tâches s’enchaînent dans l’ordre réellement exécuté par Nexora. La barre bleue suit la tâche en cours, le vert indique une réussite, le rouge un échec et le gris une annulation. Les étapes à venir restent dans le bandeau sous le graphe.

- **Chronologie** affiche les dates et les durées. **Dépendances** donne la même largeur aux tâches pour rendre visibles les plus rapides. Utiliser la molette ou les boutons de zoom, glisser pour se déplacer et cliquer sur le viseur pour recadrer.
- **Tous les essais** sépare les essais de chaque famille en tâches individuelles. Par défaut ils sont regroupés. Sélectionner une barre ou une étape pour lire son journal, puis **Suivre la tâche active** pour retrouver la sélection automatique.
- **Durées par tâche** présente chaque essai sur une ligne. Cette vue prend le relais lorsque WebGL ne fonctionne pas.
- **Revoir le flow** relit le journal à raison d’environ 1,1 seconde par transition. Cette lecture pédagogique conserve les durées mesurées et ne lance aucun calcul. **Fin de lecture** revient au résultat.
- Le studio reçoit les changements par événements serveur SSE. La connexion vérifie le projet et la session, puis transmet les événements ordonnés dès qu’un changement est détecté. Le moteur graphique consulte le dernier état reçu environ une fois par seconde. Les tâches trop brèves pour apparaître en bleu restent consultables. En cas de coupure, le client interroge le journal par HTTP. Si un proxy frontal est utilisé, désactiver la mise en mémoire tampon pour le chemin stream.

- **Annuler** arrête la publication du résultat. Le calcul en cours peut se poursuivre jusqu’au prochain point de contrôle.
- **Relancer** crée une autre exécution avec la même configuration après échec ou annulation. Le calcul repart du début. Pour modifier une cible invalide, retourner dans Expériences.
- **Rejouer** dans Modèles utilise les paramètres enregistrés d’une expérience réussie. **Réentraîner** permet de changer de données. Le lien vers l’origine apparaît si l’expérience référence un parent.
- Les journaux persistent après redémarrage. Une exécution interrompue est signalée en échec en mode SQLite. En [mode partagé](supabase.md), annuler et relancer les travaux orphelins. Les calculs antérieurs à cette mise à jour et les modèles restaurés n’ont pas d’historique détaillé reconstitué.

Le rendu Prefect utilise le worker et la file locale de Nexora, sans serveur Prefect, planificateur récurrent ni exécution distribuée.

## Charger un objet par HTTPS

Le serveur effectue la lecture. Il doit disposer d’un accès réseau au stockage. Copier un lien direct de lecture de courte durée, par exemple une URL présignée GET S3, une URL signée GCS ou un SAS Azure en lecture seule. Ne pas saisir une clé de compte ni une page de console. Utiliser HTTPS pour accéder au studio hors de la machine locale. L’application ne stocke pas l’URL dans le journal de projet. S’assurer que les proxys et outils de diagnostic ne journalisent pas les corps de requêtes ni les paramètres sensibles.

| Fournisseur | Exemples de domaines acceptés |
|---|---|
| Amazon S3 | bucket.s3.eu-west-1.amazonaws.com, s3.amazonaws.com |
| Google Cloud Storage | storage.googleapis.com, bucket.storage.googleapis.com |
| Azure Blob | compte.blob.core.windows.net |
| GitHub Raw | raw.githubusercontent.com |

Les redirections et objets compressés sont refusés. Utiliser un lien régional direct, avec le bon chemin et des autorisations valides pendant tout le téléchargement. Un proxy sortant peut être configuré dans l’environnement du serveur avec HTTPS_PROXY et une autorité privée avec REQUESTS_CA_BUNDLE pointant sur un fichier de certificats de confiance accessible par le processus. Pour Docker, ces paramètres doivent être disponibles dans le conteneur à l’exécution.

### CSV

Dans Données, choisir **Importer du cloud**, saisir un nom local et le lien. Le fichier suit les mêmes validations que l’import manuel (20 Mo, CSV UTF-8). Chaque import est une copie locale figée. Un changement du fichier distant exige un nouvel import.

Pour essayer sans créer de compte cloud, importer le CSV synthétique du dépôt et choisir la cible resiliation en classification F1 macro.

```text
https://raw.githubusercontent.com/Drakenfly1/autoML/main/exemples/clients.csv
```

### Modèle

1. Dans Modèles, sélectionner l’expérience et **Exporter .nexora**. Conserver le fichier en stockage privé. L’export est un téléchargement local, sans écriture automatique chez le fournisseur.
2. Dans le projet de destination de cette installation, ouvrir **Modèles → Importer un modèle**. Saisir le lien de lecture de l’objet ou choisir le paquet local (100 Mo maximum).
3. Vérifier le rapport et déployer manuellement. Si nécessaire, revenir à la version précédente en la sélectionnant puis en la déployant à nouveau.

Le paquet contient le pipeline, la configuration, le schéma et le rapport. Il ne joint pas le CSV mais peut contenir des informations d’entraînement sensibles, notamment les observations transformées d’un modèle de voisins. La signature HMAC assure l’intégrité et l’origine, sans chiffrement. La clé aléatoire est propre à la base Nexora (studio.db ou PostgreSQL). Protéger cette base et sauvegarder le volume complet. Une autre installation, une base réinitialisée ou une version scikit-learn incompatible ne peuvent pas restaurer le paquet.

La vérification de signature précède la désérialisation. La restauration effectue une prédiction de contrôle, conserve la référence MLflow d’origine et crée une entrée dans le projet sans réentraîner ni créer un nouveau run MLflow. Pour rejouer, importer le CSV identique **avant** le paquet afin de retrouver son empreinte SHA-256. Sans ce fichier, la prédiction et l’activation restent disponibles.

## Contrats complémentaires

Préfixe `/api/{pid}`. Les mêmes règles de session et d’en-tête X-Nexora que dans le [guide technique](exploitation.md) s’appliquent.

| Requête | Entrée et résultat | Accès |
|---|---|---|
| GET /flows/{jid}/stream | text/event-stream, instantanés du journal jusqu’à l’état final | Membre |
| GET /flows/{jid} | État, horloge serveur et événements ordonnés avec étape, état, compteur et horodatage | Membre |
| POST /cloud | JSON avec kind (csv ou model), url, name facultatif. Retourne id | Édition pour CSV, propriétaire pour modèle |
| GET /models/{jid}/export | Paquet binaire signé | Propriétaire |
| POST /models/import | Champ multipart file, retourne id | Propriétaire |

### Docker avec autorité de certification privée

Si le réseau intercepte TLS, définir REQUESTS_CA_BUNDLE sur l’hôte avec le chemin absolu du fichier PEM de confiance (certificats publics uniquement). La surcharge Compose suivante transmet le même fichier à la construction et à l’exécution, sans l’intégrer à l’image.

```bash
docker compose -f compose.yaml -f compose.ca.yaml up --build -d --wait
```

Ne pas utiliser cette surcharge sur un réseau qui ne la requiert pas.
