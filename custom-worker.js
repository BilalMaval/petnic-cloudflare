// The site's Worker: Next.js (built by OpenNext) plus an hourly timer that
// sends proof reminders and review requests. The timer calls the site's own
// /api/cron/proofs route through the self-reference binding.
import openNext from './.open-next/worker.js';

export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from './.open-next/worker.js';

// Same token as lib/cron.js: HMAC-SHA256 of a fixed phrase, keyed with a secret the Worker already has.
async function cronToken(secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('petnic-cron-v1'));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  fetch: (request, env, ctx) => openNext.fetch(request, env, ctx),

  async scheduled(event, env, ctx) {
    if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.WORKER_SELF_REFERENCE) {
      console.error('hourly jobs skipped: missing SUPABASE_SERVICE_ROLE_KEY or WORKER_SELF_REFERENCE');
      return;
    }
    const token = await cronToken(env.SUPABASE_SERVICE_ROLE_KEY);
    ctx.waitUntil(
      env.WORKER_SELF_REFERENCE.fetch(new Request('https://internal.invalid/api/cron/proofs', { method: 'POST', headers: { authorization: `Bearer ${token}` } }))
        .then(async (res) => console.log('hourly jobs responded', res.status, (await res.text()).slice(0, 300)))
        .catch((e) => console.error('hourly jobs call failed:', e?.message)),
    );
  },
};
