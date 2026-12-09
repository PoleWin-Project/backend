# Contribuer à Polewin

Les règles complètes sont dans [`AGENTS.md`](AGENTS.md). Elles valent pour les devs comme pour les agents IA.
Ce fichier en est le résumé.

## Branches

```
feature/*  ─┐
fix/*      ─┼──►  develop  ──►  main, la prod
chore/*    ─┘
hotfix/*   ───────────────────►  main, puis develop
```

- `main` : ce qui part en production. Jamais de push direct.
- `develop` : branche d'intégration. Jamais de push direct.
- `feature/*`, `fix/*`, `chore/*` : créées depuis `develop` à jour.
- `hotfix/*` : correctif urgent, créé depuis `main`, mergé dans `main` puis dans `develop`.

Nom de branche avec la carte Trello : `feature/us-89-titre-court`.

## Travailler sur une carte

1. Partir de `develop` à jour :
   ```bash
   git switch develop && git pull
   git switch -c feature/us-89-titre-court
   ```
2. Coder en suivant `AGENTS.md`. Écrire les tests de ce qu'on ajoute.
3. Committer au format Conventional Commits, en français :
   ```
   feat(leagues): ajoute le bouton pour quitter l'écurie
   fix(predictions): corrige le calcul des points en qualif
   chore(deps): met à jour expo
   ```
   Types : `feat`, `fix`, `chore`, `refactor`, `test`, `docs`.
4. Ouvrir une PR vers `develop` avec le modèle. Elle cite sa carte Trello.
5. Faire relire. On ne merge jamais sans l'approbation d'un autre membre.

## Règles d'or

- Une PR = un sujet, une carte.
- La branche est à jour avec `develop` avant le merge. Les conflits se règlent chez soi.
- Pas de nouveau dossier ni de nouvelle dépendance sans en parler dans la PR.
- Aucun secret dans le code, les commits ou les messages.
- Les règles de branche de GitHub bloquent le push direct et le merge sans approbation.

## Qualité du code

- `npm run lint` applique les règles TypeScript recommandées.
- `npm run format` applique la configuration Prettier du front au code du back.
- `eslint-suppressions.json` recense les violations antérieures à US-71. Après en avoir corrigé, lancer `npx eslint . --prune-suppressions`.
