const express = require('express');
const cors = require('cors');
const { Innertube } = require('youtubei.js');

const app = express();
app.use(cors());
app.use(express.json());

let yt = null;
const getYT = async () => {
  if (!yt) {
    const cookieStr = process.env.YT_COOKIES_B64
      ? Buffer.from(process.env.YT_COOKIES_B64, 'base64').toString('utf8')
      : (process.env.YT_COOKIES || '');
    yt = await Innertube.create({
      lang: 'en',
      location: 'US',
      cookie: cookieStr
    });
  }
  return yt;
};

app.get('/api/yt/search', async (req, res) => {
  try {
    const q = req.query.q || 'sinhala new songs';
    const limit = parseInt(req.query.limit || '20');
    const y = await getYT();
    const results = await y.search(q, { type: 'video' });

    const videos = results.videos
      .filter(v => v.type === 'Video')
      .slice(0, limit)
      .map(v => ({
        id: v.id,
        title: v.title.toString(),
        artist: v.author?.name || 'YouTube',
        duration: v.duration?.seconds || 0,
        cover: v.thumbnails?.[v.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        source: 'youtube'
      }));

    res.json({ results: videos });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/yt/stream/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const y = await getYT();
    const info = await y.getInfo(id);
    const formats = info.streaming_data?.adaptive_formats || [];
    const audio = formats
      .filter(f => f.mime_type?.startsWith('audio/') && f.url)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];

    if (!audio) return res.status(404).json({ error: 'No audio stream found' });

    res.json({
      id,
      streamUrl: audio.url,
      mimeType: audio.mime_type,
      bitrate: audio.bitrate,
      title: info.basic_info?.title,
      artist: info.basic_info?.author,
      duration: info.basic_info?.duration,
      thumbnail: info.basic_info?.thumbnail?.[0]?.url
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/', (req, res) => res.json({ status: 'Lumina YouTube Backend running', by: 'Fixo Dev' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🎵 Lumina YT Backend on port ${PORT}`));
