import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

const parseNetscapeCookies = (text) => {
  if (!text) return '';
  if (!text.includes('\t') && text.includes('=')) return text.trim();
  return text.split(/\r?\n/)
    .filter(line => line && !line.startsWith('#') && !line.startsWith('//'))
    .map(line => {
      const p = line.split('\t');
      return p.length >= 7 ? `${p[5]}=${p[6]}` : null;
    })
    .filter(Boolean).join('; ');
};

let yt = null;
const getYT = async () => {
  if (!yt) {
    const { Innertube } = await import('youtubei.js');
    const cookieHeader = parseNetscapeCookies(process.env.YT_COOKIES || '');
    console.log('Cookie header length:', cookieHeader.length);
    yt = await Innertube.create({ lang: 'en', location: 'US', cookie: cookieHeader });
    console.log('YouTube client ready');
  }
  return yt;
};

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

app.get('/api/yt/stream/:id', async (req, res) => {
  const { id } = req.params;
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
        source: 'youtubei'
      });
    }
    res.status(404).json({ error: 'No audio stream found' });
  } catch (e) {
    console.error('Stream error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/', (req, res) => res.json({
  status: 'Lumina YouTube Backend running',
  by: 'Fixo Dev'
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🎵 Lumina YT Backend on port ${PORT}`));
