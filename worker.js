import { Innertube } from 'youtubei.js/cf-worker';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json'
};

// Parse Netscape cookies.txt → single-line Cookie header
const parseNetscapeCookies = (text) => {
  if (!text) return '';
  if (!text.includes('\t') && text.includes('=')) return text.trim();
  return text
    .split(/\r?\n/)
    .filter(line => line && !line.startsWith('#') && !line.startsWith('//'))
    .map(line => {
      const p = line.split('\t');
      return p.length >= 7 ? `${p[5]}=${p[6]}` : null;
    })
    .filter(Boolean)
    .join('; ');
};

let yt = null;
const getYT = async (env) => {
  if (!yt) {
    const raw = env?.YT_COOKIES || '';
    const cookie = parseNetscapeCookies(raw);
    console.log('Cookie header length:', cookie.length);
    yt = await Innertube.create({
      lang: 'en',
      location: 'US',
      cookie: cookie
    });
    console.log('YouTube client ready');
  }
  return yt;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const q = url.searchParams.get('q');
    const id = url.searchParams.get('id');

    try {
      const y = await getYT(env);

      // ===== SEARCH =====
      if (q) {
        const results = await y.search(q, { type: 'video' });
        const videos = (results.videos || [])
          .filter(v => v.type === 'Video' && v.id)
          .slice(0, 20)
          .map(v => ({
            id: v.id,
            title: v.title?.toString?.() || '',
            artist: v.author?.name || 'YouTube',
            duration: v.duration?.seconds || 0,
            cover: v.thumbnails?.[v.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
            source: 'youtube'
          }));
        return new Response(JSON.stringify({ results: videos }), { headers: CORS });
      }

      // ===== STREAM =====
      if (id) {
        const info = await y.getBasicInfo(id);
        const formats = info.streaming_data?.adaptive_formats || [];
        const audio = formats
          .filter(f => f.mime_type?.startsWith('audio/'))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];

        if (!audio) {
          return new Response(JSON.stringify({ error: 'No audio stream found' }), { status: 404, headers: CORS });
        }

        let streamUrl = audio.url;
        if (!streamUrl && typeof audio.url === 'function') streamUrl = audio.url();
        if (!streamUrl && audio.signature_cipher) {
          try { streamUrl = info.decipher(audio.signature_cipher); } catch {}
        }
        if (!streamUrl) {
          return new Response(JSON.stringify({ error: 'Could not resolve audio URL' }), { status: 500, headers: CORS });
        }

        return new Response(JSON.stringify({
          id,
          streamUrl,
          mimeType: audio.mime_type,
          bitrate: audio.bitrate,
          source: 'cf-youtubei'
        }), { headers: CORS });
      }

      return new Response(JSON.stringify({
        status: 'Lumina Cloudflare Worker running',
        by: 'Fixo Dev',
        endpoints: { search: '/?q=sinhala+rap', stream: '/?id=VIDEO_ID' }
      }), { headers: CORS });

    } catch (e) {
      console.error('Error:', e);
      return new Response(JSON.stringify({ error: e.message, stack: e.stack }), {
        status: 500,
        headers: CORS
      });
    }
  }
};
