# CARDIO ERP

Application de gestion d’un cabinet de cardiologie. Le serveur Express authentifie les utilisateurs et contrôle l’accès à PostgreSQL. Le client React passe par les routes du serveur pour consulter et modifier les données.

## Configurer Supabase

1. Ouvrir le projet Supabase dédié et exécuter `supabase/schema.sql` dans **SQL Editor**. Le script crée les tables, active RLS, attribue les droits à la clé serveur et inscrit les tables dans la publication Realtime de Supabase. Il peut être relancé sur le même projet.
2. Copier `.env.example` vers `.env.local` et renseigner `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` et `SUPABASE_SECRET_KEY`. Les noms historiques `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` restent acceptés. Conserver la clé serveur dans l’environnement, hors du dépôt et du navigateur.
3. Renseigner `SESSION_SECRET` et `BOOTSTRAP_ADMIN_TOKEN` avec deux valeurs aléatoires distinctes. Pour générer une valeur, exécuter `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
4. Installer avec `bun install --frozen-lockfile` (Node 22 LTS et Bun). Lancer `npm run supabase:check`, puis `npm run dev` et ouvrir [localhost:3000](http://localhost:3000).
5. Sur une base vide, renseigner le code d’initialisation du serveur dans le formulaire de création du premier administrateur. Retirer `BOOTSTRAP_ADMIN_TOKEN` de l’environnement après la création du compte.

Le contrôle Supabase vérifie la disponibilité de l’API et les droits du serveur sur les tables principales avec des requêtes sans résultat. Il ne crée ni compte ni dossier patient.

## Déployer

```sh
npm run lint
npm run build
npm start
```

Configurer les variables sur l’hébergeur avant le démarrage. L’instance Express doit rester active pour exécuter les rappels indépendamment des utilisateurs connectés. Configurer `RESEND_API_KEY` et `RESEND_FROM_EMAIL` avec un expéditeur vérifié. Pour les fichiers privés, configurer le bucket Cloudflare R2 via `R2_*`.

La mise en place du schéma crée la destination PostgreSQL. Un transfert indépendant doit conserver et vérifier les dossiers Firestore, les comptes et les fichiers privés avant la bascule.
