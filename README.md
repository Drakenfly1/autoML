# Nexora AI · AutoML

**Phase 0 — Conception soumise à validation.** Le dépôt contient les spécifications et une maquette navigable. Les traitements ML, les comptes et les API restent à construire.

L’objectif est de permettre à une équipe de passer d’un CSV à une API de prédiction privée en gardant la preuve du choix du modèle, de sa qualité et de la version des données utilisée.

![Maquette de l’accueil Nexora AI](docs/design/0.png)

## Explorer la maquette

Depuis la racine du dépôt, avec Python 3, lancer `python -m http.server 8765 --bind 127.0.0.1 --directory docs/design` puis ouvrir le port local 8765 dans un navigateur. Aucun paquet à installer. Utiliser le menu ou la touche Tab pour parcourir les six vues. « Importer des données » ouvre la vue Données. La maquette ne lit aucun fichier.

![Maquette de la vue Données avant import](docs/design/1.png)

[Voir la capture mobile](docs/design/mobile.png) · Captures Chromium du prototype, sans données de démonstration.

## Dossier de conception

- [Architecture, diagrammes, stockage et sécurité](docs/architecture.md)
- [Parcours, méthode scientifique et risques](docs/produit.md)
- [Contrats REST et permissions](docs/api.md)
- [Sprints, tests de réception et suite du projet](docs/backlog.md)

Le premier jalon après validation couvrira les comptes, les organisations et les projets. Les captures de l’application remplaceront celles des maquettes à mesure que les écrans seront vérifiés.
