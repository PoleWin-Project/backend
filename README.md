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

## Modules TypeScript

Le back utilise les modules ESM. Les imports `@/` pointent vers `src/` : `tsx`
les résout en développement, Jest les mappe dans les tests et `npm run build`
réécrit les imports en chemins JavaScript utilisables par Node dans `dist/`.
Les imports TypeScript utilisent le suffixe `.js` requis par NodeNext.
Le format de test reste Jest jusqu'à US-72.

## Commandes

```bash
npm run dev              # API hors Docker, base du compose
npm test                 # tests unitaires
npm run test:db          # tests avec la base
npm run build            # compilation
npm run lint             # analyse statique
npm run format           # formatage du code
npm run migrate          # migrations
npm run migrate:status   # migrations exécutées et en attente
```

## Bases de données

| Environnement | Base | Sert à | `DATABASE_URL` |
|---|---|---|---|
| dev | Postgres du `compose.yaml` | développer en local | `.env`, voir `.env.example` |
| preprod | Neon, branche `preprod` | tester un déploiement sans risque | Infisical, environnement Development (`dev`) |
| prod | Neon, branche `production` | l'app des joueurs | Infisical, environnement Production (`prod`) |

- Le projet Neon est en région UE (Francfort), pour le RGPD.
- La branche Neon `preprod` est créée en *schema only* depuis `production` : aucune donnée réelle de joueur, seulement des données fictives.
- L'environnement Infisical Development (`dev`) pointe sur la preprod Neon, pas sur le Postgres local. En local, le back lit le `.env`, sans Infisical.
- Le back lit uniquement `DATABASE_URL` (`src/config/env.ts`). En preprod et en prod, prendre l'URL Neon avec pooling (hôte en `-pooler`, `sslmode=require`).
- Les migrations de prod passent par le déploiement. Ne jamais lancer `npm run migrate` sur la prod à la main.

```bash
npm run migrate:preprod          # applique les migrations sur preprod
npm run migrate:status:preprod   # migrations en attente sur preprod
npm run migrate:status:prod      # migrations en attente sur prod, lecture seule
```

Ces commandes demandent la CLI Infisical, connectée au projet Polewin.

## Règles

- [`AGENTS.md`](AGENTS.md) : arborescence, découpage des modules, API, base, sécurité. Lu par les agents IA.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) : branches, commits, PR.
