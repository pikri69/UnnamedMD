import { createRequire } from 'node:module';
import spotifyUrlInfo from 'spotify-url-info';
import yts from 'yt-search';

const require = createRequire(import.meta.url);
const ytdl = require('@distube/ytdl-core');
const spotty = spotifyUrlInfo(fetch);

export default {
    name: 'play',
    aliases: ['song'],

    async execute(ctx) {
        const { sock, m, from, args } = ctx;

        if (!args[0]) {
            return sock.sendMessage(from, { text: 'Masukkan judul lagu yang ingin dicari.' }, { quoted: m });
        }

        const query = args.join(' ');
        await sock.sendMessage(from, { text: `Mencari lagu: *${query}*...` }, { quoted: m });

        try {
            let title = query;
            let artist = 'Spotify';
            let cover = 'https://i.ibb.co/3S4S63q/spotify.jpg';
            let spotifyUrl = 'https://spotify.com';

            try {
                const spotifyData = await spotty.getPreview(`https://open.spotify.com/search/${encodeURIComponent(query)}`);
                if (spotifyData) {
                    title = spotifyData.title || title;
                    artist = spotifyData.artist || artist;
                    cover = spotifyData.image || cover;
                    spotifyUrl = spotifyData.link || spotifyUrl;
                }
            } catch (e) {
            }

            const searchTrack = `${title} ${artist}`;
            const ytResult = await yts(searchTrack);
            const video = ytResult.videos[0];

            if (!video) {
                return sock.sendMessage(from, { text: 'Lagu tidak ditemukan.' }, { quoted: m });
            }

            const stream = ytdl(video.url, {
                filter: 'audioonly',
                quality: 'highestaudio',
                requestOptions: {
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                    }
                }
            });

            await sock.sendMessage(from, {
                audio: { stream: stream },
                mimetype: 'audio/mpeg',
                ptt: false,
                contextInfo: {
                    externalAdReply: {
                        title: title,
                        body: artist,
                        thumbnailUrl: cover,
                        sourceUrl: spotifyUrl,
                        mediaType: 1,
                        renderLargerThumbnail: true
                    }
                }
            }, { quoted: m });

        } catch (err) {
            console.error(err);
            sock.sendMessage(from, { text: 'Gagal mengunduh lagu. Coba beberapa saat lagi.' }, { quoted: m });
        }
    }
};
