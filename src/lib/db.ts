// Acesso ao banco. Usar SOMENTE em código de servidor (Server Components, Route Handlers, Server Actions).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cliente: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (typeof window !== 'undefined') throw new Error('db() só pode ser usado no servidor');
  if (!cliente) {
    const url = process.env.SUPABASE_URL;
    const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !chave) throw new Error('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY');
    cliente = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return cliente;
}
