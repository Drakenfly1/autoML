# Raccorder Nexora à Supabase

La configuration standard conserve SQLite. Pour partager les données, les serveurs Nexora peuvent se connecter au même PostgreSQL 16 via le **Session pooler** de Supabase. La connexion reste côté serveur. Le navigateur utilise l’API Nexora et n’a besoin d’aucune clé Supabase.

| Stockage partagé dans le schéma privé nexora | Stockage sur chaque serveur |
|---|---|
| Comptes, sessions, membres, projets et droits | Processus et file de calcul |
| CSV originaux, empreintes, profils et pipelines entraînés | Répertoire de travail et copie des modèles produits localement |
| Expériences, scores, journaux, prédictions agrégées, déploiement actif et clé de signature | Historique natif MLflow et répertoire de ses artefacts |

Chaque nouvelle installation qui pointe vers cette base fait partie de la **même installation logique**. Les utilisateurs accèdent à leurs projets en se reconnectant. Le mot de passe PostgreSQL doit rester exclusivement entre les mains des administrateurs du serveur. Pour des collaborateurs ordinaires, héberger une API commune et attribuer les droits dans Projet. Ne pas distribuer la connexion PostgreSQL aux utilisateurs.

## 1. Préparer la connexion

1. Créer un projet Supabase dédié dans la région appropriée. Conserver le mot de passe de la base dans un gestionnaire de secrets.
2. Dans **Connect**, sélectionner **Session pooler** (port 5432, compatible IPv4) puis copier le modèle d’URI PostgreSQL contenant le marqueur [YOUR-PASSWORD]. Les clés anon et service_role ne conviennent pas.
3. Installer Python 3 et Docker Compose v2. Depuis la racine du dépôt, exécuter les commandes suivantes. Sous Windows, utiliser `py` si nécessaire à la place de `python`.

```bash
python configure_supabase.py
docker compose -f compose.yaml -f compose.supabase.yaml build
docker compose -f compose.yaml -f compose.supabase.yaml run --rm studio python migrate.py
```

Les deux saisies sont masquées. Coller l’URI puis le mot de passe PostgreSQL brut. L’assistant encode les caractères spéciaux et crée `.secrets/database-url` en refusant de remplacer un fichier existant. Le dossier est ignoré par Git et exclu de l’image Docker. Le secret est en clair sur le disque de l’hôte. Protéger le répertoire et ses sauvegardes avec les droits système appropriés.

La dernière commande initialise le schéma privé, les tables et le journal des flows. **Sans `--apply`, elle ne copie pas les données locales.** Attendre « Schéma PostgreSQL prêt. » avant de continuer. Si la connexion échoue, vérifier le port, le réseau, le certificat et les permissions SQL. Le serveur refuse de démarrer en cas d’échec de la connexion configurée.

## 2. Choisir une seule méthode de démarrage

**Projet neuf ou serveur supplémentaire** — passer directement à l’étape 3. Une base neuve ne contient aucun utilisateur.

**Transférer une installation SQLite existante** — terminer ou annuler tous les entraînements, arrêter toutes les instances et sauvegarder intégralement le volume local. Depuis le même répertoire Compose et avec le même nom de projet Docker que précédemment, effectuer la copie une seule fois.

```bash
docker compose stop studio
docker compose -f compose.yaml -f compose.supabase.yaml run --rm studio python migrate.py --apply
```

La source studio.db est ouverte en lecture seule. La destination doit être vide. La commande vérifie les empreintes des fichiers et des modèles terminés, reprend les comptes, les droits, les rapports, les événements et la clé de signature. Elle vérifie les nombres de lignes et annule la transaction de copie à la moindre erreur. Les sessions, clés d’API de prédiction et activations ne sont pas transférées. Les utilisateurs doivent se reconnecter et les propriétaires doivent réactiver les déploiements. Les artefacts MLflow locaux restent dans le volume d’origine.

## 3. Démarrer en mode partagé

```bash
docker compose -f compose.yaml -f compose.supabase.yaml up -d --wait
```

Dans le studio, vérifier la mention **Stockage partagé · PostgreSQL** sous Projet. Après chaque mise à jour, conserver les deux options -f et ajouter --build. Pour vérifier le partage, connecter une deuxième instance au même projet Supabase, se reconnecter et vérifier les projets, le journal et une prédiction. La route authentifiée GET /api/me doit renvoyer shared égal à true.

**Retour au mode local** — arrêter le service partagé puis utiliser `docker compose up --build -d --wait` sans surcharge. Les modifications faites dans PostgreSQL après migration restent dans PostgreSQL. Il n’existe aucune synchronisation bidirectionnelle. Ne pas supprimer le volume en revenant au mode local.

## Exploitation et limites

- Sans Docker, fournir NEXORA_DATABASE_FILE (chemin du fichier contenant l’URI) ou NEXORA_DATABASE_URL à l’environnement du serveur avant de lancer Python. Le fichier est prioritaire. Utiliser une URI PostgreSQL complète sans paramètres. Pour le transfert, utiliser le même NEXORA_HOME que l’installation locale.
- Les connexions distantes exigent la vérification TLS complète du nom et du certificat. La chaîne de confiance système est utilisée par défaut. Pour une autorité privée, fournir le chemin du certificat de confiance via NEXORA_CA_FILE, monté en lecture seule dans le conteneur si nécessaire. Les tests PostgreSQL sur la boucle locale font exception.
- Le rôle SQL doit avoir les droits de créer et gérer le schéma nexora, ses tables et ses triggers. Ne pas exposer ce schéma à la Data API ou aux rôles publics. Seuls les serveurs de confiance doivent pouvoir écrire des modèles. Les droits internes de Nexora sont appliqués par FastAPI. Restreindre les adresses réseau autorisées et sauvegarder la base.
- Les fichiers binaires sont dans PostgreSQL (BYTEA), ce qui permet de valider les données et leurs métadonnées ensemble. Surveiller la capacité et le trafic du forfait. Pour des volumes importants, prévoir un stockage objet séparé. Le studio ne crée aucun bucket Supabase Storage.
- Prévoir jusqu’à quatre connexions PostgreSQL par serveur. Les exécutions restent gérées par le processus qui les a lancées. En mode partagé, un redémarrage ne marque pas les travaux d’autres serveurs en échec. Un travail orphelin doit être annulé puis relancé. Il n’y a pas encore de reprise distribuée automatique.
- La configuration a été validée sur PostgreSQL 16 local. Toutes les commandes d’intégration du workflow GitHub utilisent une base éphémère dédiée. Ne jamais utiliser la base de production comme cible de tests.

## Windows · erreur SSL certificate verify failed

Le client PostgreSQL dans Docker doit pouvoir vérifier le certificat du serveur. Une connexion pgAdmin à localhost concerne uniquement le serveur local. Ne changez pas son mot de passe.

Depuis le tableau de bord du projet Supabase, chercher **Database → Settings → SSL Configuration** et télécharger le certificat racine de la base. Enregistrer le fichier PEM sous `.secrets/supabase-ca.crt` dans le dépôt. Ne pas remplacer `.secrets/database-url`. Éviter les certificats récupérés sur une connexion non vérifiée.

Dans PowerShell, depuis le dossier autoML, avec l’image déjà construite et le secret de connexion présent, exécuter les commandes suivantes.

```powershell
$dc = @("-f", "compose.yaml", "-f", "compose.supabase.yaml", "-f", "compose.supabase.tls.yaml")
docker compose @dc run --rm studio python migrate.py
```

Après « Schéma PostgreSQL prêt. », reprendre à l’étape 2. Pour la suite, conserver les trois fichiers Compose avec `docker compose @dc` dans la même session PowerShell. Le paramètre NEXORA_CA_FILE conserve la vérification du nom du serveur et de la chaîne TLS. La surcharge compose.ca.yaml utilisée pour le proxy HTTP est indépendante.

Si l’erreur TLS persiste, vérifier que l’hôte est celui du Session pooler du projet, que le certificat est au format PEM et que le réseau ne substitue pas un certificat d’entreprise. Ne pas désactiver la vérification TLS.
