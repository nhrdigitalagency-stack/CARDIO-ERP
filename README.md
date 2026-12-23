# CARDIO ERP

Application de gestion d’un cabinet de cardiologie. Le serveur Express authentifie les utilisateurs et contrôle l’accès à PostgreSQL. Le client React passe par les routes du serveur pour consulter et modifier les données.

## Configurer Supabase

1. Sur une nouvelle base Supabase, exécuter `supabase/schema.sql` dans **SQL Editor**, puis les fichiers de `supabase/migrations/` par ordre de nom. Ces migrations installent notamment la validation transactionnelle, le verrou des rappels, la contrainte de réservation et les codes de connexion.
2. Copier `.env.example` vers `.env.local` et renseigner `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` et `SUPABASE_SECRET_KEY`. Les noms historiques `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` restent acceptés. Conserver la clé serveur dans l’environnement, hors du dépôt et du navigateur.
3. Renseigner `SESSION_SECRET` et `BOOTSTRAP_ADMIN_TOKEN` avec deux valeurs aléatoires distinctes. Pour générer une valeur, exécuter `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
4. Installer avec `bun install --frozen-lockfile` (Node 22 LTS et Bun). Lancer `npm run supabase:check`, puis `npm run dev` et ouvrir [localhost:3000](http://localhost:3000).
5. Sur une base vide, renseigner le code d’initialisation du serveur dans le formulaire de création du premier administrateur. Retirer `BOOTSTRAP_ADMIN_TOKEN` de l’environnement après la création du compte.

Le contrôle Supabase vérifie la disponibilité de l’API et les droits du serveur sur les tables principales avec des requêtes sans résultat. Il ne crée ni compte ni dossier patient.

## Déployer sur Vercel

Le projet utilise `vercel.json` à la racine. La commande `npm run build:vercel` produit le site dans `dist/` et compile le serveur Express dans `build/api.mjs`. La fonction `api/index.mjs` sert les routes `/api/*`, y compris les vidéos et les sous-titres protégés par rôle.

1. Renseigner les variables serveur dans Vercel, dont `APP_URL`, les trois variables Supabase, `SESSION_SECRET` et `CARDIO_CRON_SECRET`. Garder les secrets hors de Git et des variables `VITE_*`.
2. Après déploiement, vérifier que `/api/system/status` renvoie `supabaseConnected` et `supabaseSchemaReady` à `true`. Sans session, `/api/guide` doit répondre 401.
3. Dans Supabase Vault, enregistrer la valeur de `CARDIO_CRON_SECRET` sous le nom `cardio_erp_cron`. Utiliser une valeur aléatoire distincte de 32 octets encodée en hexadécimal. Vérifier le domaine dans [le script de planification](supabase/schedule-reminders.sql) avant de l’exécuter sur le projet de production. Le planificateur appelle le serveur toutes les cinq minutes sans session utilisateur.
4. Contrôler que `lastReminderRunAt` avance après chaque passage. Une tâche échue doit générer une seule notification interne par responsable et par jour. Les e-mails nécessitent `RESEND_API_KEY` et `RESEND_FROM_EMAIL` avec un expéditeur vérifié. Le stockage privé des pièces jointes et du logo utilise les variables `R2_*`.

## Utiliser les comptes

Dans **Administration**, créer le compte puis transmettre le code affiché en privé à son destinataire. Un renouvellement invalide le précédent code. Chaque profil dispose de son onglet **Guide**. Le rôle administrateur donne accès aux huit guides. Pour accéder également aux consultations, le responsable du cabinet doit cumuler les rôles administrateur et médecin.

## Héberger sur un serveur Express permanent

```sh
npm run lint
npm run build
npm start
```

Sur ce type d’hébergement, le processus Express possède son propre minuteur. Ne configurer qu’un planificateur par base.

La mise en place du schéma crée la destination PostgreSQL. Un transfert indépendant doit conserver et vérifier les dossiers Firestore, les comptes et les fichiers privés avant la bascule.
