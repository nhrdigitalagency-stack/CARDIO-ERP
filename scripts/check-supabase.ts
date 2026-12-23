import { getEnvConfig } from '../server/config/env';
import { repository } from '../server/repositories/SupabaseRepository';

const { supabaseUrl, supabasePublishableKey } = getEnvConfig();
if (supabaseUrl && supabasePublishableKey) {
  try {
    const response = await fetch(new URL('/auth/v1/settings', supabaseUrl), {
      headers: { apikey: supabasePublishableKey },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    console.log(`API publique Supabase : HTTP ${response.status}`);
    if (!response.ok) process.exitCode = 1;
  } catch {
    console.error('API publique Supabase indisponible.');
    process.exitCode = 1;
  }
}

const result = await repository.testConnection();
console.log(JSON.stringify(result));
if (!result.ok || !result.schemaReady) process.exitCode = 1;
