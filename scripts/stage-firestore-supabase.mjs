import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

const batchLimit = 2 * 1024 * 1024;

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function requestJson(fetcher, url, options, service) {
  const response = await fetcher(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${service} a répondu HTTP ${response.status}.`);
  return response.json();
}

function parseSupabaseOrigin(value) {
  const url = value && URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SUPABASE_URL doit être l’origine HTTPS du projet Supabase.');
  }
  return url;
}

async function callSupabase(destination, functionName, params, fetcher) {
  const { url, key } = destination;
  return requestJson(fetcher, new URL(`/rest/v1/rpc/${functionName}`, url), {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify(params),
  }, 'Supabase');
}

async function verifySnapshotAccess(destination, snapshotId, fetcher) {
  const result = await callSupabase(
    destination, 'cardio_verify_firestore_snapshot', { p_id: snapshotId }, fetcher,
  );
  if (result !== null) throw new Error('Un instantané Supabase utilise déjà cet identifiant.');
}

export async function checkSupabaseConnection({ url, publishableKey, secretKey, fetcher = fetch }) {
  if (!publishableKey?.startsWith('sb_publishable_')) {
    throw new Error('Renseigner SUPABASE_PUBLISHABLE_KEY avec la clé publique du projet.');
  }
  await requestJson(fetcher, new URL('/auth/v1/settings', url), {
    headers: { apikey: publishableKey },
  }, 'Supabase Auth');

  if (!secretKey) return { project: url.hostname, publicApi: true, snapshotAccess: 'unconfigured' };
  if (!secretKey.startsWith('sb_secret_')) {
    throw new Error('SUPABASE_SECRET_KEY doit contenir une clé serveur Supabase (sb_secret_).');
  }
  const snapshotId = randomUUID();
  await verifySnapshotAccess({ url, key: secretKey }, snapshotId, fetcher);

  const response = await fetcher(new URL('/rest/v1/rpc/cardio_verify_firestore_snapshot', url), {
    method: 'POST',
    headers: { apikey: publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ p_id: snapshotId }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (![401, 403, 404].includes(response.status)) {
    throw new Error(`Le refus d’accès public à l’instantané n’a pas pu être confirmé (HTTP ${response.status}).`);
  }
  return { project: url.hostname, publicApi: true, snapshotAccess: 'server-only' };
}

export async function stageFirestoreSnapshot({
  sourcePath, readAt, getAccessToken, destination, fetcher = fetch, snapshotId = randomUUID(),
}) {
  let count = 0;
  let batch = [];
  let batchSize = 0;
  const documentHashes = [];

  async function writeBatch(expectedCount = null) {
    const result = await callSupabase(destination, 'cardio_stage_firestore_snapshot', {
      p_id: snapshotId, p_source_path: sourcePath, p_read_at: readAt,
      p_documents: batch, p_expected_count: expectedCount,
    }, fetcher);
    if (result !== (expectedCount ?? batch.length)) {
      throw new Error('Supabase a confirmé un nombre de documents inattendu.');
    }
    batch = [];
    batchSize = 0;
  }

  const prefix = `${sourcePath}/`;

  function firestoreUrl(path) {
    return `https://firestore.googleapis.com/v1/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  async function readPage(url, collectionQuery) {
    const token = await getAccessToken();
    const headers = { Authorization: `Bearer ${token}` };
    return requestJson(fetcher, url, collectionQuery ? {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(collectionQuery),
    } : { headers }, 'Firestore');
  }

  async function recordDocument(document) {
    count++;
    if (!destination) return;
    const row = { document_path: document.name.slice(prefix.length), payload: JSON.stringify(document) };
    documentHashes.push({
      path: Buffer.from(row.document_path),
      digest: sha256(row.document_path) + sha256(row.payload),
    });
    const entrySize = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (batch.length && batchSize + entrySize > batchLimit) await writeBatch();
    batch.push(row);
    batchSize += entrySize;
  }

  async function walkCollection(path) {
    let pageToken;
    do {
      const url = new URL(firestoreUrl(path));
      // Missing parent documents can still contain collections.
      url.searchParams.set('showMissing', 'true');
      url.searchParams.set('pageSize', '100');
      url.searchParams.set('readTime', readAt);
      if (!destination) url.searchParams.set('mask.fieldPaths', 'cardioMigrationInventoryOnly');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const page = await readPage(url);
      for (const document of page.documents ?? []) {
        if (typeof document.name !== 'string' || document.name.slice(0, document.name.lastIndexOf('/')) !== path) {
          throw new Error('Firestore a renvoyé un document hors de la collection demandée.');
        }
        if (document.updateTime) await recordDocument(document);
        await walkDocument(document.name);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
  }

  async function walkDocument(path) {
    let pageToken;
    do {
      const page = await readPage(`${firestoreUrl(path)}:listCollectionIds`, {
        pageSize: 100, readTime: readAt, pageToken,
      });
      for (const id of page.collectionIds ?? []) await walkCollection(`${path}/${id}`);
      pageToken = page.nextPageToken;
    } while (pageToken);
  }

  if (destination) await verifySnapshotAccess(destination, snapshotId, fetcher);
  await walkDocument(sourcePath);

  if (destination) {
    if (batch.length) await writeBatch();
    await writeBatch(count);
    const sourceHash = createHash('sha256');
    documentHashes.sort((left, right) => Buffer.compare(left.path, right.path));
    for (const document of documentHashes) sourceHash.update(document.digest);
    const targetHash = await callSupabase(
      destination, 'cardio_verify_firestore_snapshot', { p_id: snapshotId }, fetcher,
    );
    if (targetHash !== sourceHash.digest('hex')) {
      throw new Error(`Le contenu de l’instantané Supabase ${snapshotId} diffère de Firestore.`);
    }
  }
  return { count, readAt, ...(destination ? { snapshotId, verified: true } : {}) };
}

async function main() {
  dotenv.config({ path: ['.env.local', '.env'], quiet: true });
  const args = process.argv.slice(2);
  const [mode] = args;
  if (args.length > 1 || (mode && !['--check', '--apply'].includes(mode))) {
    throw new Error('Usage : node scripts/stage-firestore-supabase.mjs [--check | --apply]');
  }
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (mode === '--check') {
    const result = await checkSupabaseConnection({
      url: parseSupabaseOrigin(process.env.SUPABASE_URL?.trim()),
      publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY?.trim(),
      secretKey,
    });
    console.log(JSON.stringify(result));
    return;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const databaseId = process.env.FIREBASE_DATABASE_ID?.trim();
  if (!projectId || !databaseId || /\//.test(projectId) || /\//.test(databaseId)) {
    throw new Error('Le projet et la base Firestore source doivent être indiqués.');
  }

  let destination;
  if (mode === '--apply') {
    if (!secretKey?.startsWith('sb_secret_')) {
      throw new Error('SUPABASE_SECRET_KEY doit contenir une clé serveur Supabase (sb_secret_).');
    }
    const url = parseSupabaseOrigin(process.env.SUPABASE_URL?.trim());
    destination = { url, key: secretKey };
  }

  const accessToken = process.env.FIRESTORE_ACCESS_TOKEN?.trim();
  if (!accessToken) throw new Error('FIRESTORE_ACCESS_TOKEN requis.');
  const clock = await fetch('https://firestore.googleapis.com', { method: 'HEAD' });
  const serverTime = Date.parse(clock.headers.get('date'));
  if (!Number.isFinite(serverTime)) throw new Error('Horloge Firestore indisponible.');
  const result = await stageFirestoreSnapshot({
    sourcePath: `projects/${projectId}/databases/${databaseId}/documents`,
    readAt: new Date(serverTime - 1000).toISOString(),
    getAccessToken: async () => accessToken,
    destination,
  });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'La copie Firestore a échoué.');
    process.exitCode = 1;
  });
}
