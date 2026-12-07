# Frigo Vivant — Ce que tu dois faire de ton côté

Ces étapes te reviennent, parce qu'elles touchent tes comptes et tes clés. Pendant que tu les fais, je corrige le code. Quand une étape est faite, dis-le-moi, mais ne me colle jamais de clé.

Ton projet Supabase (`pdpqrbrkxfmzeysjlpob`) n'est pas dans le compte Supabase relié à Claude : je n'y vois que « Ocarto » et « OBSERVE ».

---

## Étape 1 — Fermer la faille Supabase (5 min)

**Où :** supabase.com → projet Frigo Vivant → **SQL Editor** → New query.

1. Colle tout le contenu de `supabase-schema.sql` (à la racine du projet), puis clique sur **Run**. Ce script :
   - crée les tables protégées par compte ;
   - coupe l'accès anonyme à l'ancienne table `frigo_vivant_app_data`, sans rien supprimer.
2. Pour vérifier, lance dans un terminal ouvert dans le dossier du projet :

```bash
curl -s "https://pdpqrbrkxfmzeysjlpob.supabase.co/rest/v1/frigo_vivant_app_data?select=updated_at" -H "apikey: $(grep VITE_SUPABASE_ANON_KEY .env.local | cut -d= -f2-)"
```

Le résultat attendu est `[]` ou une erreur de permission. Si une date s'affiche, la faille est encore ouverte.

> Pourquoi c'est sans risque : la version en ligne n'utilise plus l'ancienne table. Elle cherche la nouvelle (`frigo_vivant_user_data`), qui n'existe pas encore, ce qui explique aussi que la synchro ne marche pas aujourd'hui. Tes données ne sont donc que sur ton téléphone. Elles seront envoyées vers ton compte à ta première connexion.

## Étape 2 — Régler la connexion (3 min)

**Où :** Supabase → **Authentication** → **URL Configuration**.

- **Site URL** : `https://frigo-vivant.netlify.app`
- **Redirect URLs**, en ajouter deux : `https://frigo-vivant.netlify.app/**` et `http://localhost:5173/**`

Ensuite, dans **Authentication → Providers → Email**, vérifie que la connexion par e-mail est activée. J'ajoute la connexion par lien reçu par e-mail, qui ne demande aucune configuration Google. Si tu préfères Google, il faut aussi activer ce fournisseur avec un identifiant client OAuth.

## Étape 3 — Ta clé IA (5 min)

Je te conseille **OpenRouter** : une seule clé sert pour Sarah, le ticket photo et les recettes.

1. Sur openrouter.ai → **Keys** → **Create key**.
2. Mets une **limite de crédit** sur la clé, par exemple 5 $ par mois. C'est ton plafond de dépense.
3. Range la clé dans ton gestionnaire de mots de passe. Ne la colle **pas** dans le chat.

Modèle conseillé : `anthropic/claude-haiku-5.5`. Il lit les images et sait utiliser des outils, ce qui est indispensable pour que Sarah agisse. Il coûte environ 0,10 $ par million de jetons envoyés.

## Étape 4 — Variables Netlify (5 min)

**Où :** app.netlify.com → site frigo-vivant → **Site configuration** → **Environment variables** → Add a variable. Pour les secrets, coche « Contains secret values ».

| Variable | Valeur |
|---|---|
| `SUPABASE_URL` | la même valeur que `VITE_SUPABASE_URL` |
| `SUPABASE_PUBLISHABLE_KEY` | la même valeur que `VITE_SUPABASE_ANON_KEY` (une clé publique) |
| `OPENROUTER_API_KEY` | ta clé OpenRouter (**secret**) |
| `OPENROUTER_MODEL` | `anthropic/claude-haiku-5.5` |
| `OPENROUTER_VISION_MODEL` | `anthropic/claude-haiku-5.5` |
| `TICKET_AI_PROVIDER` | `openrouter` |
| `RECIPE_AI_PROVIDER` | `openrouter` |
| `AI_ALLOWED_USER_ID` | ton identifiant Supabase (voir l'étape 5) |

**Recommandé pour l'iPhone** : `ELEVENLABS_API_KEY` (secret). Dans l'app installée sur l'écran d'accueil, le micro du navigateur se coupe souvent. L'app enregistre alors ta phrase et la fait transcrire par ElevenLabs, pour moins d'1 centime par phrase. Ajoute `ELEVENLABS_VOICE_ID` si tu veux aussi une voix plus naturelle pour Sarah. Clé à créer sur elevenlabs.io → Developers → API Keys, avec un plafond de crédits.

**Ne crée jamais de variable `VITE_…` contenant une clé secrète.** Tout ce qui commence par `VITE_` est envoyé au téléphone de n'importe quel visiteur.

## Étape 5 — Ton compte et ton identifiant (après la première connexion)

1. Une fois la nouvelle version déployée (étape 6), ouvre l'app → icône profil → **Compte**. Entre ton e-mail. Si tu n'as pas encore de mot de passe, déplie « Pas de mot de passe ? Recevoir un lien par e-mail », ouvre le lien sur le même appareil, puis enregistre ton mot de passe (8 caractères minimum).
2. Dans Supabase → **Authentication** → **Users**, copie l'**UID** de ta ligne. Ce n'est pas un secret : tu peux me le donner.
3. Colle-le dans `AI_ALLOWED_USER_ID` sur Netlify, puis lance **Deploys → Trigger deploy**.

## Étape 5 bis — Plusieurs appareils

- La synchro se fait **élément par élément** : une modification faite sur un appareil ne remplace pas les autres éléments modifiés ailleurs. Elle se relance quand tu reviens sur l'app.
- Si ce téléphone et le compte ont déjà chacun des données différentes, l'app ne choisit pas à ta place. Dans **Compte** :
  - « Sauvegarder les données de cet appareil » : le compte prend ce téléphone ;
  - « Restaurer la sauvegarde Supabase » : ce téléphone prend le compte.
  Une copie de l'ancienne version reste sur l'appareil.
- Mets à jour **tous** tes appareils (ouvre l'app une fois, en ligne) : une ancienne version ouverte ailleurs peut réécrire l'ancien format.

## Étape 6 — Déployer la nouvelle version

Le site est publié avec la commande Netlify, depuis ton Mac. Je peux le faire après ton feu vert, ou tu lances toi-même, depuis le dossier de travail :

```bash
npm run build && netlify deploy --prod --dir dist --functions netlify/functions --site <ID du site, visible dans Netlify → Site configuration>
```

## Étape 7 — Test sur ton iPhone

Fais ces tests dans l'app installée sur l'écran d'accueil :

- L'accueil indique quoi manger, sans aucun clic.
- Dans « Je cuisine », dis « suivant » : l'étape change.
- Dis ou écris à Sarah « j'ai acheté 2 poireaux » : le stock change, et un bouton Annuler s'affiche.
