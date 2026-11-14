# Frigo Vivant

Application web mobile-first pour gérer l’inventaire alimentaire, les repas, les courses et le rythme gourmand avec Sarah.

## V1

- React + TypeScript + Vite
- Tailwind CSS
- Données locales immédiates dans `localStorage`, avec migration vers un compte personnel Supabase
- Export / import JSON
- Navigation : Accueil, Inventaire, Repas, Courses, Profil
- Jardin gourmand facultatif, sans retrait de points ni jugement
- Planning mensuel ajustable, fenêtres de repas souples et adaptation solaire pour Les Vans / Chambonas
- Profil de cuisine modifiable : four, plaques gaz, extracteur Jazz Max, rice cooker, marmite et autres appareils
- Recettes filtrées selon le matériel réellement disponible
- Import de recettes depuis une page web, un PDF texte ou un EPUB, avec aperçu avant validation et normalisation française optionnelle
- Blocage de l’avoine, du bœuf et du jambon dans les suggestions
- Espaces de stockage personnalisables, y compris congélateur masquable et réactivable

## Lancer

```bash
npm install
npm run dev
```

Puis ouvrir l’URL affichée par Vite.

## Architecture

```text
src/
  components/  composants UI réutilisables
  data/        données d’exemple
  lib/         logique métier, stockage local et points d’extension futurs
  pages/       écrans principaux
  styles/      Tailwind et styles globaux
```

Les types métier sont dans `src/types.ts`, dont `StorePriceRecord` pour préparer le suivi de prix, la comparaison par magasin et le prix au kilo ou au litre.
Les signatures de futures capacités sont regroupées dans `src/lib/futureCapabilities.ts`.

## V2 envisagée

- Historique d’achats et prix par produit
- Comparaison entre Les Rayols, Biocoop et magasins en ligne
- Recherche de produits chez La Fourche ou équivalent
- Suggestions économiques
- Direction alimentaire ou objectif sportif choisi explicitement, sans score de conformité santé

## Synchronisation Supabase et Google Agenda

L’application reste utilisable hors ligne, puis synchronise le profil et l’état de l’application vers Supabase après connexion Google. Le fichier `supabase-schema.sql` désactive l’ancien document anonyme et active des politiques RLS par utilisateur. Il crée aussi les tables métier prêtes pour stock, recettes, prix, jardin et liens Agenda.

1. Ouvrir le SQL Editor Supabase.
2. Exécuter `supabase-schema.sql`.
3. Activer le fournisseur Google dans Supabase Auth et renseigner les URL de redirection de l’application.
4. Créer un client OAuth Google pour l’Agenda, avec l’URL de callback Netlify.
5. Déployer l’application et les fonctions Netlify.

Variables publiques de l’application :

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Variables Netlify privées, jamais dans Vite ni dans Git :

```bash
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=...
GOOGLE_CALENDAR_CLIENT_ID=...
GOOGLE_CALENDAR_CLIENT_SECRET=...
GOOGLE_CALENDAR_STATE_SECRET=...
GOOGLE_CALENDAR_TOKEN_KEY=...
GOOGLE_CALENDAR_REDIRECT_URI=https://<site>/.netlify/functions/google-calendar-callback
RECIPE_AI_PROVIDER=auto
DEEPSEEK_API_KEY=...
OPENROUTER_API_KEY=...
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
ELEVENLABS_MODEL=eleven_multilingual_v2
```

Les jetons Google sont chiffrés avant stockage dans `calendar_connections`; les fonctions Netlify sont les seules à pouvoir les lire. Les titres d’événements sont utilisés en mémoire pour proposer des créneaux et ne sont pas persistés.

## Voix de Sarah

Sarah fonctionne sans réseau avec la meilleure voix française disponible sur l’iPhone. ElevenLabs est une option de synthèse plus naturelle : la clé `ELEVENLABS_API_KEY` et une voix détenue par le compte `ELEVENLABS_VOICE_ID` sont configurées dans Netlify, jamais dans l’application. L’app repasse sur la voix locale si ElevenLabs est indisponible. Whisper est destiné à la transcription audio, pas à la voix de Sarah ; l’écoute actuelle utilise d’abord la reconnaissance vocale du navigateur, qui reste gratuite et immédiate.

## Import de recettes et n8n

L’import multiple accepte un lien public, un PDF (texte ou numérisé avec OCR), un EPUB sans DRM, TXT, MD, HTML et du texte collé. Les recettes complètes sont ajoutées automatiquement. Les copies identiques sont ignorées en conservant leurs sources ; les versions suffisamment proches restent des variantes intégrales de la recette principale. La planification utilise la version choisie.

La fonction `normalize-recipe` renvoie `{ recipes: [...] }` et utilise `DEEPSEEK_API_KEY` ou `OPENROUTER_API_KEY`, exclusivement côté serveur. Les portions sont bornées à 16 000 caractères, sans tronquer le livre. Si l’IA est indisponible, seules les fiches complètes lisibles par le parseur local sont ajoutées ; la portion est signalée pour reprise et la traduction n’est pas annoncée comme réussie. Les documents et checkpoints sont conservés dans IndexedDB sur cet appareil ; un nouvel import remplace le suivi précédent, pas les recettes déjà ajoutées. Fichiers : 25 Mo maximum, EPUB décompressé : 80 Mo maximum. Les liens binaires sont limités à 3 Mo par le proxy ; pour un livre plus gros, importer directement le fichier.

Un lien Notebook privé ne donne pas accès à son contenu : copier ses recettes ou importer un export PDF/TXT. Le lien enregistré séparément reste un favori de source, pas une recette.

Validation : `npm test` (fixtures synthétiques, aucun appel IA payant), puis `npm run build`. Prévisualisation avec les fonctions : `netlify dev --offline --no-open --port 5178 --target-port 5179 --command 'npm run dev -- --host 127.0.0.1 --port 5179'`. Le serveur Vite seul n’émule pas les fonctions Netlify.

Pour une automatisation n8n sur un serveur personnel, le flux recommandé est :

1. Déclencheur Webhook n8n recevant une URL ou un fichier depuis un dossier surveillé.
2. Téléchargement et extraction du contenu, puis appel du même modèle de recette structurée.
3. Validation n8n : titre, ingrédients, étapes, quantités et matériel requis.
4. Écriture dans Supabase via une fonction serveur dédiée ou une clé service stockée dans les credentials n8n, jamais dans le navigateur.
5. Ajout automatique des recettes complètes via le même moteur de regroupement, et bilan des fiches incomplètes à corriger.

n8n peut ensuite surveiller un dossier « recettes à traiter », envoyer un rappel lorsque plusieurs recettes utilisent un même produit du stock, ou déclencher une proposition mensuelle. Il ne doit pas modifier directement les quantités consommées : cette écriture reste réservée à la validation finale de cuisson dans Sarah.
# Analyse photo des tickets

La fonction `analyze-ticket-image` est désactivée tant que les variables serveur `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (ou `SUPABASE_ANON_KEY`), `AI_ALLOWED_USER_ID`, `OPENROUTER_API_KEY` et `OPENROUTER_VISION_MODEL` ne sont pas définies dans le contexte Functions. `AI_ALLOWED_USER_ID` doit correspondre à l'identifiant Supabase du propriétaire. Le modèle doit accepter les images. Ne jamais utiliser de préfixe `VITE_` pour une clé secrète. La session et l'identifiant du propriétaire sont vérifiés côté serveur ; l'utilisateur doit accepter l'envoi avant chaque analyse. L'OCR local reste disponible sans ces paramètres. La configuration seule ne vérifie pas la facturation ni la qualité du modèle.
