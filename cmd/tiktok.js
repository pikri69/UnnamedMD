import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import path from 'path';
export default {
    name: 'tiktok',
    aliases: ['tt', 'ttdl', 'tiktokdl'],

    async execute(ctx) {
        const { sock, m, from, args, prefix, command, axios, fs, os } = ctx;

        if (!args[0]) {
            return sock.sendMessage(from, {
                text: `⚠️ *Penggunaan Salah*\n\n*Contoh:*\n\`${prefix + command} https://vt.tiktok.com/xxxx/\``
            }, { quoted: m });
        }

        const audioKeywords = ['mp3', 'audio', 'aud', 'suara', 'sound', 'song'];
        const videoKeywords = ['mp4', 'video', 'vid'];

        let isAudio = false;
        let isVideo = false;
        let url = args[0];

        if (audioKeywords.includes(args[0].toLowerCase())) {
            isAudio = true;
            url = args[1];
        } else if (videoKeywords.includes(args[0].toLowerCase())) {
            isVideo = true;
            url = args[1];
        }

        if (!url || !/tiktok\.com/i.test(url)) {
            return sock.sendMessage(from, {
                text: `⚠️ *URL TikTok tidak valid.*`
            }, { quoted: m });
        }

        if (!isAudio && !isVideo) {
            const imagePath = path.join(__dirname, '../assets/tiktok.png');
            const imageBuffer = fs.readFileSync(imagePath);

            return await sock.sendButtonV2(from, {
                image: imageBuffer,
                subtitle: 'tiktok',
                body: 'Silakan pilih format media yang ingin diunduh:',
                buttons: [
                    { id: `${prefix}${command} video ${url}`, text: 'Video 📹' },
                    { id: `${prefix}${command} audio ${url}`, text: 'Audio 🎵' }
                ]
            }, m);
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        const apiProviders = [
            async (targetUrl) => {
                const res = await axios.get(`https://api.siputzx.my.id/api/tiktok/v2?url=${encodeURIComponent(targetUrl)}`, { timeout: 15000 });
                if (res.data?.status && res.data?.data) {
                    const d = res.data.data;
                    return {
                        video: d.no_watermark_link_hd || d.no_watermark_link,
                        audio: d.music_link,
                        images: Array.isArray(d.slides) && d.slides.length > 0 ? d.slides : null
                    };
                }
                throw new Error('API 1 Error');
            },
            async (targetUrl) => {
                const res = await axios.get(`https://tikwm.com/api/?url=${encodeURIComponent(targetUrl)}`, { timeout: 15000 });
                if (res.data?.code === 0 && res.data?.data) {
                    const d = res.data.data;
                    return {
                        video: d.hdplay || d.play,
                        audio: d.music,
                        images: Array.isArray(d.images) && d.images.length > 0 ? d.images : null
                    };
                }
                throw new Error('API 2 Error');
            },
            async (targetUrl) => {
                const res = await axios.get(`https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(targetUrl)}`, { timeout: 15000 });
                if (res.data?.video || res.data?.images) {
                    const d = res.data;
                    return {
                        video: d.video?.noWatermark || d.video?.watermark,
                        audio: d.music?.play_url,
                        images: Array.isArray(d.images) ? d.images.map(img => typeof img === 'string' ? img : img.url) : null
                    };
                }
                throw new Error('API 3 Error');
            }
        ];

        let result = null;
        for (const fetchApi of apiProviders) {
            try {
                result = await fetchApi(url);
                if (result && (result.video || result.audio || (result.images && result.images.length > 0))) break;
            } catch (e) {}
        }

        if (!result) {
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            return sock.sendMessage(from, { text: '❌ Gagal mengunduh media dari semua server.' }, { quoted: m });
        }

        try {
            // const caption = `🎵 *TIKTOK DOWNLOADER*`;
            const caption = ``;

            if (isAudio) {
                if (!result.audio) throw new Error('Audio tidak ditemukan.');
                await sock.sendMessage(from, {
                    audio: { url: result.audio },
                    mimetype: 'audio/mp4',
                    ptt: false
                }, { quoted: m });
            } else {
                if (result.images && result.images.length > 0) {
                    for (let i = 0; i < result.images.length; i++) {
                        await sock.sendMessage(from, {
                            image: { url: result.images[i] },
                            caption: i === 0 ? caption : ''
                        }, { quoted: m });
                    }
                } else if (result.video) {
                    await sock.sendMessage(from, {
                        video: { url: result.video },
                        caption: caption,
                        mimetype: 'video/mp4'
                    }, { quoted: m });
                } else {
                    throw new Error('Video tidak ditemukan.');
                }
            }

            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ Gagal mengirimkan media: ${err.message}` }, { quoted: m });
        }
    }
};
