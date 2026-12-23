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
  if (!text.includes('\t') && text.includes('=')) {
    return text.trim();
  }
  return text
    .split(/\r?\n/)
    .filter(line => line && !line.startsWith('#') && !line.startsWith('//'))
    .map(line => {
      const parts = line.split('\t');
      if (parts.length >= 7) {
        return `${parts[5]}=${parts[6]}`;
      }
      return null;
    })
    .filter(Boolean)
    .join('; ');
};

// =====================================================
// YouTube client (youtubei.js — ESM import)
// =====================================================
let yt = null;
const getYT = async () => {
  if (!yt) {
    const { Innertube } = await import('youtubei.js');
    const rawCookies = process.env.YT_COOKIES || '';
    const cookieHeader = parseNetscapeCookies(rawCookies);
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
// GET /api/yt/search?q=...&limit=20
// =====================================================
app.get('/api/yt/search', async (req, res) => {
  try {
    const q = req.query.q || 'sinhala new songs';
    const limit = parseInt(req.query.limit || '20', 10);
    const y = await getYT();
    const results = await y.search(q, { type: 'video' });

    const videos = (results.videos || [])
      .filter(v => v.type === 'Video' && v.id)
      .slice(0, limit)
      .map(v => ({
        id: v.id,
        title: v.title?.toString?.() || '',
        artist: v.author?.name || 'YouTube',
        duration: v.duration?.seconds || 0,
        cover: v.thumbnails?.[v.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        source: 'youtube'
      }));

    res.json({ results: videos });
  } catch (e) {
    console.error('Search error:', e);
    res.status(500).json({ error: e.message });
  }
});

// =====================================================
// GET /api/yt/stream/:id
// Try youtubei.js → fallback @distube/ytdl-core (CJS dynamic import)
// =====================================================
app.get('/api/yt/stream/:id', async (req, res) => {
  const { id } = req.params;

  // Try 1: youtubei.js
  try {
    const y = await getYT();
    const info = await y.getInfo(id);
    const formats = info.streaming_data?.adaptive_formats || [];
    const audio = formats
      .filter(f => f.mime_type?.startsWith('audio/') && f.url)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];

    if (audio?.url) {
      return res.json({
        id,
        streamUrl: audio.url,
        mimeType: audio.mime_type,
        bitrate: audio.bitrate,
        source: 'youtubei',
        title: info.basic_info?.title,
        artist: info.basic_info?.author,
        duration: info.basic_info?.duration,
        thumbnail: info.basic_info?.thumbnail?.[0]?.url
      });
    }
  } catch (e) {
    console.log('youtubei.js failed:', e.message);
  }

  // Try 2: @distube/ytdl-core (CJS dynamic import)
  try {
    const ytdlModule = await import('@distube/ytdl-core');
    const ytdl = ytdlModule.default || ytdlModule;
    const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${id}`);
    const audioFormats = info.formats
      .filter(f => f.hasAudio && !f.hasVideo)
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
    return res.status(404).json({ error: 'No audio stream found' });
  } catch (e) {
    console.error('ytdl-core failed:', e.message);
    return res.status(500).json({ error: e.message });
  }
});

// =====================================================
// Health check
// =====================================================
app.get('/', (req, res) => res.json({
  status: 'Lumina YouTube Backend running',
  by: 'Fixo Dev'
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🎵 Lumina YT Backend on port ${PORT}`));
