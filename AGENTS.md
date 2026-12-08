# Backend Polewin : règles pour les agents IA

API de Polewin, application de pronostics F1. Express 5, TypeScript, Node 26, PostgreSQL.
Ce fichier est lu automatiquement par Claude Code et Codex. `CLAUDE.md` le charge.

Le bloc des règles communes est le même dans tous les repos Polewin.
Ne le modifie pas ici : sa source est le repo `.github` de l'organisation.

<!-- regles-communes:debut -->
## Règles communes Polewin

### Contrôle humain
- Propose d'abord, attends un « ok », puis agis. Une étape à la fois.
- Jamais de mode auto-accept ni de `--dangerously-skip-permissions`.
- Respecte le cadrage d'architecture. Un écart se discute avant d'être codé.

### Toute demande qui modifie le code
Peu importe la formulation : « fais le ticket 89 », « ajoute un bouton pour
quitter l'écurie », « la page des pronos plante », « change la couleur du header ».
Dès que la demande demande de modifier du code, suis ce déroulé complet.
Une question ou une explication n'est pas concernée : réponds simplement.

1. Retrouve la carte Trello.
   - Le dev donne un numéro ou un titre : lis cette carte.
   - Sinon, cherche la carte qui correspond à la demande et propose-la au dev.
   - Aucune carte ne correspond : propose d'en créer une avant de coder.
   🛑 Attends que le dev confirme la carte.
2. Lis le code concerné. Propose un plan découpé en tâches. 🛑 Attends l'ok.
3. Crée la branche depuis `develop` à jour : `feature/us-89-titre-court`,
   ou `fix/…` pour un bug.
4. Code tâche par tâche, en suivant les règles de ce fichier. 🛑 Ok à chaque tâche.
5. Écris ou complète les tests. Lance-les, avec le lint et les types.
6. Vérifie la sécurité du diff : secrets, données perso, failles.
7. Mets à jour la doc touchée : `swagger.yaml`, README, `contracts`.
8. Propose le commit, puis la PR vers `develop` avec le modèle. 🛑 Ok avant push.
9. Vérifie chaque critère d'acceptation de la carte, un par un.

Si une étape échoue, arrête-toi et explique. Ne saute jamais une étape.
Même un petit changement suit ce déroulé : il sera juste plus court.

### Sécurité
- Ne lis jamais : `.env`, `.env.*` sauf `.env.example`, `*.pem`, `*.key`, `*.p8`, `*.p12`, `.infisical.json`.
- Aucun secret dans le code, les logs, les tests ou les messages de commit.
- Aucune donnée réelle de joueur dans les prompts, les tests ou les seeds.

### Git
- Branches : `feature/*`, `fix/*`, `chore/*` depuis `develop`. `hotfix/*` depuis `main`.
- Commits : Conventional Commits, en français. `feat(scope): description`.
- Interdit : push sur `main` ou `develop`, `push --force`, `reset --hard`, merger une PR.
- Une PR = un sujet. Elle passe la CI avant relecture.

### Code
- TypeScript strict. Pas de `any` sans commentaire qui le justifie.
- Pas de nouveau dossier racine ni de nouvelle dépendance sans accord en PR.
- Node 26, version lue dans `.nvmrc`.

### Prod
- Ne touche jamais à la prod ni à sa base. Le déploiement passe par la CI.
<!-- regles-communes:fin -->

## Règles du back

### Cible et transition
Le cadrage du 07/12/2026 fixe la cible. Le code migre carte par carte.
- Une brique cible pas encore en place : suis le code existant. N'introduis
  jamais la cible au milieu d'un autre ticket, ni une troisième façon de faire.
- Ne refais pas du code hors du périmètre de la carte, même s'il est ancien.

| Sujet | Aujourd'hui | Cible | Carte |
|---|---|---|---|
| ORM | Sequelize | Drizzle | US-46 |
| Tests | Jest | Vitest | US-72 |
| Modules JS | CommonJS | ESM, alias `@/` | US-69 |
| Auth | JWT maison | Better Auth | US-40 |
| Temps réel | `ws` | Socket.io | US-58 |
| Schémas | `<module>.dto.ts` | `<module>.schema.ts`, puis `contracts` | — |
| Réponses | enveloppe et `_links` | ressource directe | — |
| Erreurs | `AppError` | RFC 9457 | US-74 |

Quand une migration est finie, sa ligne sort de ce tableau.

### Arborescence
- `src/config/` : env validé par Zod, logger
- `src/db/` : connexion, schéma, migrations
- `src/lib/` : erreurs, middlewares, utils communs. Rien de métier
- `src/modules/<module>/` : tout le métier
- `src/jobs/` : tâches BullMQ. `src/realtime/` : temps réel
- `app.ts`, `server.ts`, `worker.ts`

Aucun autre dossier dans `src/`. Pas de `helpers/`, `services/` ou `utils/` global.

### Un module
Toujours les mêmes fichiers, même pour un petit module :
`<module>.routes.ts`, `.controller.ts`, `.service.ts`, `.repository.ts`,
`.schema.ts`, `.test.ts`.

- Routes : URL et middlewares seulement
- Controller : lit la requête, appelle le service, renvoie la réponse. Aucune logique
- Service : le métier et les droits sur la ressource
- Repository : accès base seulement. Aucun autre fichier ne parle à la base
- Un fichier dépasse 400 lignes : découpe-le

### API
- Zod sur body, params et query de chaque route
- `requireAuth` et `requireRole` sur les routes. Droits sur une ressource
  vérifiés dans le service : un joueur ne lit que ses données
- Préfixe `/api/v1`. Changement cassant : `/api/v2`, jamais en silence
- Listes longues paginées par curseur
- Erreur inattendue : log et Sentry, jamais de détail technique au client

### Base
- Migration : une par changement, relue en PR, jamais modifiée une fois mergée
- Toujours compatible avec la version d'avant : ajouter, basculer, supprimer plus tard
- `snake_case` en base, `camelCase` en TypeScript
- Identifiant interne entier, `public_id` UUID dans les URL
- Dates en `timestamptz`, en UTC
- Seeds fictifs, dev seulement

### Logs et données perso
- Pino seulement, jamais `console.log`
- Jamais d'e-mail, de mot de passe, de jeton ou de cookie dans un log
- Une donnée perso nouvelle : prévoir sa suppression avec le compte

### Jobs et temps réel
- Tout travail long ou qui peut échouer passe par un job : e-mails, push,
  résolution des pronos, synchro F1
- Clé unique par job : jamais de double crédit de points
- Événements temps réel typés et validés. Appartenance vérifiée avant
  d'entrer dans une room

### Tests
- Chaque service a ses tests. Un bug corrigé arrive avec le test qui le prouve
- Base de test dédiée, vidée entre les tests. Jamais la base de dev

### Commandes
```bash
docker compose up -d     # API et Postgres
npm run dev              # API hors Docker
npm test                 # tests unitaires
npm run test:db          # tests avec la base
npm run build            # compilation
npm run migrate          # migrations
```
