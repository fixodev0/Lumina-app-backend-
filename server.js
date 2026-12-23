import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

// =====================================================
// Parse Netscape cookies.txt → single-line Cookie header
// =====================================================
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

// =====================================================
// Sleep helper (for retry / backoff)
// =====================================================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// =====================================================
// YouTube client (youtubei.js)
// =====================================================
let yt = null;
const getYT = async () => {
  if (!yt) {
    const { Innertube } = await import('youtubei.js');
    const cookieHeader = parseNetscapeCookies(process.env.YT_COOKIES || '');
    console.log('Cookie header length:', cookieHeader.length);
    yt = await Innertube.create({
      lang: 'en',
      location: 'US',
      cookie: cookieHeader
    });
    console.log('YouTube client ready');
  }
  return yt;
};

// =====================================================
// Health check
// =====================================================
app.get('/', (req, res) =>
  res.json({ status: 'Lumina YouTube Backend running', by: 'Fixo Dev' })
);

// =====================================================
// GET /api/yt/search?q=...&limit=20
// =====================================================
app.get('/api/yt/search', async (req, res) => {
  try {
    const q = req.query.q || 'sinhala new songs';
    const limit = parseInt(req.query.limit || '20', 10);
    const y = await getYT();
    const results = await y.search(q, { type: 'video' });

    const videos = (results.videos || [])
      .filter((v) => v.type === 'Video' && v.id)
      .slice(0, limit)
      .map((v) => ({
        id: v.id,
        title: v.title?.toString?.() || '',
        artist: v.author?.name || 'YouTube',
        duration: v.duration?.seconds || 0,
        cover:
          v.thumbnails?.[v.thumbnails.length - 1]?.url ||
          `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        source: 'youtube'
      }));

    res.json({ results: videos });
  } catch (e) {
    console.error('Search error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// =====================================================
// GET /api/yt/stream/:id
// Try 1: youtubei.js (retry on 429)
// Try 2: @distube/ytdl-core (retry on 429)
// =====================================================
app.get('/api/yt/stream/:id', async (req, res) => {
  const { id } = req.params;
  const videoUrl = `https://www.youtube.com/watch?v=${id}`;
  const errors = [];

  // ---------- Try 1: youtubei.js ----------
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const y = await getYT();
      const info = await y.getBasicInfo(id);
      const formats = info.streaming_data?.adaptive_formats || [];

      const audio = formats
        .filter((f) => f.mime_type?.startsWith('audio/'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];

      if (audio) {
        let url = audio.url;
        if (!url && typeof audio.url === 'function') url = audio.url();
        if (!url && audio.signature_cipher) {
          try { url = info.decipher(audio.signature_cipher); } catch {}
        }

        if (url) {
          return res.json({
            id,
            streamUrl: url,
            mimeType: audio.mime_type,
            bitrate: audio.bitrate,
            source: 'youtubei-18'
          });
        }
      }

      // Fallback: chooseFormat
      try {
        const fmt = await info.chooseFormat({ type: 'audio', quality: 'best' });
        if (fmt?.url) {
          return res.json({
            id,
            streamUrl: fmt.url,
            mimeType: fmt.mime_type,
            bitrate: fmt.bitrate,
            source: 'youtubei-18-choose'
          });
        }
      } catch {}
    } catch (e) {
      const msg = e?.message || String(e);
      errors.push(`youtubei attempt ${attempt + 1}: ${msg}`);
      console.log('youtubei failed:', msg);

      if (/429/.test(msg) && attempt === 0) {
        console.log('429 hit — waiting 5s before retry...');
        await sleep(5000);
        continue;
      }
      break;
    }
  }

  // ---------- Try 2: @distube/ytdl-core ----------
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ytdlMod = await import('@distube/ytdl-core');
      const ytdl = ytdlMod.default || ytdlMod;

      const info = await ytdl.getInfo(videoUrl);
      const audioFormats = (info.formats || [])
        .filter((f) => f.hasAudio && !f.hasVideo)
        .sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));

      const audio = audioFormats[0];
      if (audio?.url) {
        return res.json({
          id,
          streamUrl: audio.url,
          mimeType: audio.mimeType,
          bitrate: audio.audioBitrate,
          source: 'ytdl-core',
          title: info.videoDetails?.title,
          artist: info.videoDetails?.author?.name,
          duration: parseInt(info.videoDetails?.lengthSeconds || '0', 10),
          thumbnail: info.videoDetails?.thumbnails?.[0]?.url
        });
      }
    } catch (e) {
      const msg = e?.message || String(e);
      errors.push(`ytdl-core attempt ${attempt + 1}: ${msg}`);
      console.log('ytdl-core failed:', msg);

      if (/429/.test(msg) && attempt === 0) {
        console.log('429 hit — waiting 5s before retry...');
        await sleep(5000);
        continue;
      }
      break;
    }
  }

  // ---------- All failed ----------
  const isRate = errors.some((e) => /429/.test(e));
  return res.status(isRate ? 429 : 500).json({
    error: isRate
      ? 'YouTube rate limit (429) — wait a few minutes, then retry'
      : 'All stream methods failed',
    details: errors.slice(-3)
  });
});

// =====================================================
// Start server
// =====================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🎵 Lumina YT Backend on port ${PORT}`));
