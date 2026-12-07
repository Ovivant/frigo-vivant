# Frigo Vivant — Plan avant la mise en production

Audit du 14/11/2026, fait sur le code réellement déployé : le dossier principal, dont l'état n'est pas commité. L'app a été testée en local au format téléphone, avec les données d'exemple, et la version en ligne a été sondée de l'extérieur.

## 1. État réel

Ce qui existe déjà et fonctionne :

- 35 tests automatiques qui passent, et un build sans erreur.
- Un mode cuisine étape par étape, avec voix et commandes « suivant », « répète » et « étape N ». En fin de recette, les quantités consommées sont retirées du stock, y compris partiellement.
- Un catalogue de 446 recettes, des imports de recettes, un planning sur 4 jours et sur un mois, Google Agenda.
- Un ticket lu par IA (fonction Netlify `analyze-ticket-image`), avec tesseract en solution de secours.
- Une architecture de sécurité saine dans le code : compte Supabase obligatoire, sécurité par ligne (RLS) par utilisateur, clés IA uniquement côté serveur (fonctions Netlify) et IA réservée à ton compte (`AI_ALLOWED_USER_ID`).

## 2. Bloquants (P0) — à régler avant tout

| # | Problème constaté | Preuve |
|---|---|---|
| 1 | **Le code en ligne n'est pas versionné.** 30 fichiers modifiés et environ 5 000 lignes, plus `netlify/`, `tests/` et `scripts/`, n'existent que dans iCloud. Le dernier commit sur GitHub date d'avant tout ce travail. | `git status` dans le dossier principal |
| 2 | **Faille de données.** L'ancienne table `frigo_vivant_app_data` reste lisible, et probablement modifiable, par n'importe qui avec la clé publique contenue dans le JS en ligne. La migration `supabase-schema.sql`, qui la ferme, n'a jamais été appliquée. | Requête anonyme → 200, ligne `goulven-local-v1` présente |
| 3 | **Toute l'IA est coupée en production.** Sarah, la voix et la lecture du ticket répondent 503 « Accès IA non configuré côté serveur ». Les variables d'environnement Netlify manquent. | `POST /.netlify/functions/sarah-chat` → 503 |

## 3. Critique d'un concurrent

1. **« Quoi manger ? » n'a pas de réponse.** Sur l'accueil, la moitié de l'écran affiche un slogan. Ensuite, « Trouver une idée » ouvre une page qui propose un autre bouton, « Trouver une idée rapide ». Les idées s'affichent alors tout en bas d'une page de 7 500 px (environ 9 écrans), sous le catalogue et NotebookLM, sans aucun retour visible. Un concurrent afficherait directement : **« Ce soir : X — 20 min — [Je cuisine] [Autre idée] »**.
2. **Les idées sont des gabarits.** « Bol minute épinards frais » ou « Poêlée anti-gaspi » ne sont pas des recettes et n'ont pas d'étapes, alors que 446 fiches complètes dorment dans le catalogue.
3. **Rien n'aide à anticiper.** Rien ne dit « ce soir, cuis le riz en double pour demain » ou « sors le poisson du congélateur ». C'est pourtant ce qui fait gagner du temps.
4. **La gamification coche des cases.** XP, niveaux, « jardin gourmand » et badges vont à l'inverse de « me faciliter la vie ».
5. **Sarah bavarde mais n'agit pas.** Son prompt système dit explicitement « Tu ne peux pas modifier les données ». La voix ne peut donc pas gérer le stock, les repas ni les courses.
6. **La voix est fragile sur iPhone.** La reconnaissance vocale du navigateur (`webkitSpeechRecognition`) se coupe souvent sur iOS, surtout dans une app installée sur l'écran d'accueil. Il n'y a pas non plus de verrou d'écran (`wakeLock`) : l'écran s'éteint en pleine recette.
7. **L'app est lourde.** Le fichier JS principal pèse 1,5 Mo (380 Ko compressé), sans compter le moteur tesseract et la langue française.
8. **La synchro reste fragile.** Tout le compte est enregistré comme un seul document. Au premier conflit entre deux appareils, la synchro s'arrête et demande d'exporter. Les tables détaillées prévues dans le schéma ne sont pas utilisées.

## 4. Plan

### Phase 0 — Sécuriser (½ journée, bloquant)

1. Commiter l'état actuel sur une branche et le pousser sur GitHub. Vérifier que le dépôt est **privé**.
2. Appliquer `supabase-schema.sql` sur le projet `pdpqrbrkxfmzeysjlpob`, puis vérifier qu'une requête anonyme sur `frigo_vivant_app_data` échoue.
3. Renseigner les variables d'environnement Netlify (Site → Environment variables, portée « Functions »). **C'est là que vivent tes clés API**, jamais dans le code ni dans une variable `VITE_*` :
   - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `AI_ALLOWED_USER_ID` (ton identifiant utilisateur Supabase)
   - `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (Sarah et lecture du ticket)
   - les clés ElevenLabs si tu gardes cette voix
   - Fixer un **plafond de dépense** chez le fournisseur IA.
4. Redéployer, puis vérifier, connecté : Sarah répond, le ticket photo est lu et la synchro fonctionne.

### Phase 1 — « Le prochain repas est évident »

- Nouvel accueil : **une seule carte** « Ce soir / Demain midi : [recette] », avec temps, ingrédients déjà en stock et deux boutons, « Je cuisine » et « Autre idée ». S'il y a un repas planifié, c'est lui ; sinon, c'est la meilleure recette faisable du catalogue (stock qui expire, profil, mémoire des goûts), calculée en local et donc disponible hors ligne.
- En dessous, un bloc **« À préparer d'avance »** : il couvre les 2 ou 3 prochains repas planifiés et rassemble les tâches anticipables (tremper, décongeler, cuire en double, découper). Il est généré par l'IA au moment de la planification puis mis en cache.
- En troisième, un bloc **« Courses utiles »** : seulement ce qui manque pour les repas planifiés.
- Gamification masquée par défaut, slogan supprimé, idées en tête de page.

### Phase 2 — Mode cuisine mains libres fiable

- Écran toujours allumé (`wakeLock`) et police très lisible.
- Écoute continue là où elle tient. Sur iPhone, repli sur un grand bouton « parler » et sur une transcription côté serveur, par exemple ElevenLabs Scribe avec la clé déjà prévue, à valider.
- Commandes : suivant, précédent, répète, « minuteur 10 minutes », « combien de farine ? ».
- **À tester sur ton iPhone, avec l'app installée sur l'écran d'accueil.**

### Phase 3 — Sarah agit (texte et voix)

- La fonction serveur Sarah passe à l'appel d'outils : ajouter ou consommer du stock, planifier un repas, ajouter aux courses, cocher un achat.
- Les actions s'appliquent directement, avec un bandeau « Annuler » plutôt qu'une confirmation à chaque fois.
- La voix devient simplement une autre façon de parler à Sarah, avec le même point d'entrée.

### Phase 4 — Ticket et performance

- La lecture IA devient la voie par défaut. Tesseract est chargé à la demande, ou supprimé.
- Découpage du code (chargement à la demande des pages lourdes : PDF, catalogue, OCR).

### Phase 5 — Données robustes

- Synchronisation par élément (aliment, repas, article), avec fusion, plutôt qu'un document unique. Fini les blocages de synchro.

## 5. Avancement (14/11/2026)

| Phase | État |
|---|---|
| 0 — Code versionné | ✅ poussé sur GitHub le 07/12/2026 (branche `claude/project-thread-dypfu2`, reprise de `claude/frigo-vivant-production-d6e95b` et du travail non commité du 05/12) |
| 0 — Faille Supabase, clés Netlify | ⏳ à faire de ton côté : voir `docs/MISE-EN-ROUTE.md` |
| 1 — Accueil « prochain repas », à préparer d'avance, courses utiles | ✅ (`src/lib/nextMeal.ts`, tests) |
| 2 — Mode cuisine mains libres, écran allumé, minuteurs, « combien de… » | ✅ en code, ⏳ à tester sur iPhone |
| 3 — Sarah agit (stock, courses, repas), avec ou sans IA, bouton Annuler | ✅ (`sarahActions.ts`, fonction `sarah-agent`) |
| 4 — Écrans chargés à la demande, cache hors ligne | ✅ partiel : React, Supabase et icônes en fichiers séparés (`vite.config.ts`). Reste le catalogue de recettes (678 Ko, `src/data/recipeCatalog.json`), chargé au démarrage |
| 5 — Synchro par élément | ✅ en code (`src/lib/itemSync.ts`, `src/lib/supabaseSync.ts`, tests de fusion). ⏳ à tester sur deux appareils réels |

## 6. Critères de passage en production

- [ ] P0 réglés : commit fait et poussé ✅, faille fermée et vérifiée, IA répondant en ligne
- [ ] Sur iPhone : ouvrir l'app → savoir quoi manger en moins de 5 secondes, sans clic
- [ ] Une recette complète cuisinée à la voix sans toucher l'écran
- [ ] Une phrase vocale « j'ai acheté 2 poireaux et du comté » met le stock à jour
- [ ] Deux appareils utilisés le même jour sans conflit bloquant
- [ ] Tests automatiques au vert, plafond de dépense IA en place
