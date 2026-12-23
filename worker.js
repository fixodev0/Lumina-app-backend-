// Cloudflare Worker — Lumina YouTube API
// Deploy via Cloudflare Dashboard → Workers & Pages → Create Worker

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
  'https://pipedapi.leptons.xyz',
  'https://piped-api.codespace.cz',
  'https://pipedapi.darkness.services'
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json'
};

const CACHE_TTL = 5 * 60 * 1000; // 5 min search cache
const STREAM_TTL = 30 * 60 * 1000; // 30 min stream cache

// Simple in-memory cache (Worker instances have ~30s lifetime, but helps with bursts)
const cache = new Map();

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const q = url.searchParams.get('q');
    const id = url.searchParams.get('id');

    // ===== SEARCH =====
    if (q) {
      const cacheKey = `search:${q}`;
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.time < CACHE_TTL) {
        return new Response(JSON.stringify(cached.data), { headers: CORS_HEADERS });
      }

      for (const base of PIPED_INSTANCES) {
        try {
          const r = await fetch(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(6000)
          });
          if (!r.ok) continue;

          const j = await r.json();
          const items = (j.items || []).filter(v => v.url && v.type !== 'channel');

          const results = items.slice(0, 20).map(v => {
            const vid = v.url.split('=')[1] || v.url.split('/').pop();
            return {
              id: vid,
              title: v.title || '',
              artist: v.uploaderName || 'YouTube',
              duration: v.duration || 0,
              cover: v.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              source: 'youtube'
            };
          }).filter(v => v.id);

          if (results.length) {
            const data = { results, provider: base };
            cache.set(cacheKey, { time: Date.now(), data });
            return new Response(JSON.stringify(data), { headers: CORS_HEADERS });
          }
        } catch (e) {
          // Try next instance
          continue;
        }
      }

      return new Response(JSON.stringify({ results: [], error: 'All Piped instances failed' }), {
        status: 200,
        headers: CORS_HEADERS
      });
    }

    // ===== STREAM =====
    if (id) {
      const cacheKey = `stream:${id}`;
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.time < STREAM_TTL) {
        return new Response(JSON.stringify(cached.data), { headers: CORS_HEADERS });
      }

      for (const base of PIPED_INSTANCES) {
        try {
          const r = await fetch(`${base}/streams/${id}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(8000)
          });
          if (!r.ok) continue;

          const j = await r.json();
          const audios = (j.audioStreams || []).filter(a => a.url);
          audios.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

          if (audios[0]?.url) {
            const data = {
              id,
              streamUrl: audios[0].url,
              mimeType: audios[0].mimeType || 'audio/mp4',
              bitrate: audios[0].bitrate,
              source: `piped:${base}`,
              title: j.title,
              artist: j.uploader,
              duration: j.duration,
              thumbnail: j.thumbnail
            };
            cache.set(cacheKey, { time: Date.now(), data });
            return new Response(JSON.stringify(data), { headers: CORS_HEADERS });
          }
        } catch (e) {
          continue;
        }
      }

      return new Response(JSON.stringify({ error: 'All Piped instances failed' }), {
        status: 500,
        headers: CORS_HEADERS
      });
    }

    // ===== HEALTH =====
    return new Response(JSON.stringify({
      status: 'Lumina Cloudflare Worker running',
      by: 'Fixo Dev',
      endpoints: {
        search: '/?q=sinhala+rap',
        stream: '/?id=VIDEO_ID'
      }
    }), { headers: CORS_HEADERS });
  }
};
