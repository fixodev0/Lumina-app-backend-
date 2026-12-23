import express from 'express';
import cors from 'cors';
import YTDlpWrap from 'yt-dlp-wrap';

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
// yt-dlp setup
// =====================================================
const ytDlp = new YTDlpWrap('/opt/render/project/src/yt-dlp');

// Download yt-dlp binary on startup if it doesn't exist
(async () => {
  try {
    await YTDlpWrap.downloadFromGithub('/opt/render/project/src/yt-dlp');
    console.log('yt-dlp binary ready');
  } catch (e) {
    console.log('yt-dlp download failed:', e.message);
  }
})();

// =====================================================
// GET /api/yt/search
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
// Primary: yt-dlp → Fallback: youtubei.js
// =====================================================
app.get('/api/yt/stream/:id', async (req, res) => {
  const { id } = req.params;
  const videoUrl = `https://www.youtube.com/watch?v=${id}`;

  // Try 1: yt-dlp
  try {
    console.log('Trying yt-dlp for', id);
    const output = await ytDlp.execPromise([
      videoUrl,
      '--dump-single-json',
      '--no-warnings',
      '--no-call-home',
      '--no-check-certificates',
      '--prefer-free-formats',
      '--skip-download',
      '-f', 'bestaudio/best'
    ]);

    const data = JSON.parse(output);
    const formats = data.formats || [];
    const audio = formats
      .filter(f => f.acodec !== 'none' && f.vcodec === 'none' && f.url)
      .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];

    const streamUrl = audio?.url || data.url;
    if (streamUrl) {
      return res.json({
        id,
        streamUrl,
        mimeType: audio?.ext ? `audio/${audio.ext}` : 'audio/mp4',
        bitrate: audio?.abr,
        source: 'yt-dlp',
        title: data.title,
        artist: data.uploader,
        duration: data.duration,
        thumbnail: data.thumbnail
      });
    }
  } catch (e) {
    console.log('yt-dlp failed:', e.message);
  }

  // Try 2: youtubei.js
  try {
    console.log('Trying youtubei.js for', id);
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
    console.log('youtubei.js fallback failed:', e.message);
  }

  return res.status(500).json({
    error: 'All stream providers failed. Try again in a minute.'
  });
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
