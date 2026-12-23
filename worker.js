const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
  'https://pipedapi.leptons.xyz',
  'https://piped-api.codespace.cz',
  'https://pipedapi.darkness.services'
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json'
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const q = url.searchParams.get('q');
    const id = url.searchParams.get('id');

    // SEARCH
    if (q) {
      for (const base of PIPED_INSTANCES) {
        try {
          const r = await fetch(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
          });
          if (!r.ok) continue;
          const j = await r.json();
          const results = (j.items || [])
            .filter(v => v.url && v.type !== 'channel')
            .slice(0, 20)
            .map(v => {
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
            return new Response(JSON.stringify({ results, provider: base }), { headers: CORS });
          }
        } catch (e) { continue; }
      }
      return new Response(JSON.stringify({ results: [] }), { headers: CORS });
    }

    // STREAM
    if (id) {
      for (const base of PIPED_INSTANCES) {
        try {
          const r = await fetch(`${base}/streams/${id}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
          });
          if (!r.ok) continue;
          const j = await r.json();
          const audios = (j.audioStreams || []).filter(a => a.url);
          audios.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          if (audios[0]?.url) {
            return new Response(JSON.stringify({
              id,
              streamUrl: audios[0].url,
              mimeType: audios[0].mimeType || 'audio/mp4',
              bitrate: audios[0].bitrate,
              source: 'cloudflare-piped'
            }), { headers: CORS });
          }
        } catch (e) { continue; }
      }
      return new Response(JSON.stringify({ error: 'No stream found' }), { status: 500, headers: CORS });
    }

    return new Response(JSON.stringify({
      status: 'Lumina Cloudflare Worker running',
      by: 'Fixo Dev',
      endpoints: { search: '/?q=sinhala+rap', stream: '/?id=VIDEO_ID' }
    }), { headers: CORS });
  }
};
