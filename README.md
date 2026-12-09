# Polewin : backend

API de Polewin, application de pronostics F1. Express 5, TypeScript, Node 26, PostgreSQL.

Ce repo fait partie du projet Polewin. Pour installer tout le projet, voir le
[README du repo PoleWin](https://github.com/PoleWin-Project/PoleWin) et son `setup.sh`.

## Lancer en local

Prérequis : Node 26, Docker.

```bash
cp .env.example .env     # puis renseigner JWT_SECRET : openssl rand -hex 32
docker compose up -d     # API et Postgres, migrations appliquées au démarrage
```

- API : http://localhost:8000, santé sur `/api/v1/health`
- Doc de l'API : http://localhost:8000/api/v1/docs, en dev seulement
- Logs : `docker compose logs -f backend`
- Arrêter : `docker compose down`

## Image de production

Construire l'image, puis exécuter les migrations comme étape distincte du
déploiement, avant de démarrer l'API :

```bash
docker build -f Dockerfile.prod -t polewin-backend:prod .
docker run --rm --env-file /chemin/vers/variables-prod polewin-backend:prod node dist/db/run-migrations.js up
docker run --rm --env-file /chemin/vers/variables-prod -p 8000:8000 polewin-backend:prod
```

Les deux conteneurs doivent accéder à la même base PostgreSQL. L'API tourne
avec l'utilisateur `node` et expose son état sur `/api/v1/health`.

## Commandes

```bash
npm run dev              # API hors Docker, base du compose
npm test                 # tests unitaires
npm run test:db          # tests avec la base
npm run build            # compilation
npm run lint             # analyse statique
npm run format           # formatage du code
npm run migrate          # migrations
```

## Règles

- [`AGENTS.md`](AGENTS.md) : arborescence, découpage des modules, API, base, sécurité. Lu par les agents IA.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) : branches, commits, PR.
