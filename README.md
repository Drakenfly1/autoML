# Nexora AI · Studio AutoML

Application locale en français pour passer d’un CSV à une API de prédiction privée. Nexora compare cinq familles de modèles, explique les résultats et permet de revenir à une version antérieure. Le premier lancement est vide.

![Accueil de Nexora AI](docs/screens/accueil.png)

## Démarrage

Avec Docker Compose v2, depuis la racine du dépôt, lancer `docker compose up --build -d --wait`. Ouvrir [le studio local](http://127.0.0.1:8765) puis **Créer un compte**. Les fichiers et les modèles persistent dans le volume Docker nexora. Arrêter avec `docker compose down`. Définir NEXORA_PORT pour changer de port.

<details>
<summary>Installation Python 3.12 sans Docker</summary>

Sur Linux ou macOS, dans un environnement virtuel neuf, exécuter les commandes suivantes.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8765
```

Sous Windows, activer l’environnement avec `.venv\Scripts\Activate.ps1`. Utiliser un seul worker. PostgreSQL et Node ne sont pas requis. Le stockage local est dans `var/` ou dans le répertoire indiqué par NEXORA_HOME.

</details>

## Stockage partagé avec Supabase

Le mode local reste activé par défaut. [Configurer Supabase PostgreSQL et migrer SQLite](docs/supabase.md) pour partager les projets, CSV, modèles et journaux entre plusieurs serveurs. Le raccordement utilise une connexion privée côté serveur. La page **Projet** indique le mode utilisé.

## Premier entraînement

[Télécharger les trois CSV de test et voir les cibles à sélectionner](exemples/README.md)

1. Créer un projet et importer un CSV UTF-8 avec en-têtes uniques. Le fichier peut utiliser la virgule, le point-virgule, la tabulation ou la barre verticale. Utiliser le point décimal.
2. Examiner les valeurs absentes, les distributions et les doublons. Cliquer sur **Configurer** et choisir la cible. Vérifier la proposition de tâche, en particulier pour les entiers.
3. Exclure les identifiants et les variables qui dévoilent le résultat. N’utiliser que des observations indépendantes. Choisir la métrique et la préférence de stabilité.
4. Entraîner puis consulter le classement et le test réservé. Le propriétaire peut déployer le gagnant s’il dépasse la référence. Copier la clé affichée une seule fois.
5. Dans **Déploiements**, prédire ou comparer deux saisies successives. Dans **Suivi**, vérifier les appels, les erreurs et la dérive. Une nouvelle expérience ne remplace jamais automatiquement le service actif.

![Import avant sélection d’un fichier](docs/screens/import.png)

[Connexion](docs/screens/connexion.png) · [Version mobile](docs/screens/mobile.png) · Captures Chromium de l’application avant import, compte masqué.

## Flows et stockage cloud

**Flows** utilise le composant graphique officiel de Prefect et le journal d’exécution Nexora. La barre bleue s’allonge pendant le calcul et passe au vert quand la tâche réussit. Cocher **Tous les essais** pour examiner chaque tâche ou choisir **Revoir le flow** pour suivre les transitions à un rythme plus lent, sans relancer l’entraînement.

![Vue Flows et journal des essais](docs/screens/flows.png)

- **Données → Importer du cloud** accepte une URL HTTPS directe vers un CSV sur S3, Google Cloud Storage, Azure Blob ou GitHub Raw.
- **Modèles → Exporter .nexora** télécharge le pipeline et son rapport. Déposer le paquet dans un espace privé puis ouvrir **Importer un modèle** avec un lien signé ou le fichier local.
- La restauration exige la même installation et une activation explicite. Elle fonctionne sans le CSV d’origine. Les formats pickle et joblib externes sont refusés.

[Guide des flows, des permissions et des liens temporaires](docs/flows.md)

## Trois outils pour décider

- **Préférence de stabilité** — À score moyen comparable, favoriser un modèle qui varie moins entre les partitions de validation.
- **Comparaison de scénarios** — Saisir une première situation, changer quelques variables et comparer les prédictions. Les simulations restent hors des statistiques du service.
- **Sensibilité locale** — Remplacer chaque variable à tour de rôle par sa médiane ou sa modalité dominante. Lire la variation de la prédiction ou de la probabilité de la classe retenue.

## Vérification et documentation

Lancer `python -m pytest -q` après installation des dépendances. Les tests génèrent des données éphémères dans un espace séparé. Aucune donnée utilisateur ni clé API ne doit être ajoutée à Git.

| Composant | Implémentation |
|---|---|
| Interface adaptative, thèmes et animation Canvas | [web](web) |
| Comptes, rôles, travaux, suivi et inférence | [app.py](app.py) |
| Profilage, scikit-learn, Optuna TPE et MLflow | [engine.py](engine.py) |
| Installation, API réelle, méthode et limites | [Guide technique](docs/exploitation.md) |
| Vérifications automatiques | [Tests](tests) et [workflow CI](.github/workflows/tests.yml) |

**Périmètre** — Traitements locaux avec stockage partagé facultatif, pour essais privés. L’isolation est par projet. Le déploiement active une route dans le serveur local. Avant une exposition publique ou l’import de données sensibles, lire les [limites de sécurité](docs/exploitation.md#sécurité-et-exploitation).

Les [diagrammes](docs/architecture.md), [contrats cibles](docs/api.md), [parcours](docs/produit.md) et [sprints](docs/backlog.md) décrivent la conception initiale et les évolutions envisagées. Le schéma OpenAPI servi sous `/openapi.json` fait foi pour la version actuelle.
