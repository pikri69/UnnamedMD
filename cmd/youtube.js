import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import __mod1__ from '../lib/ytdlp.js';
const { create } = __mod1__;
const youtubeDl = create('yt-dlp');
import path from 'path';
import { prepareWAMessageMedia } from '@whiskeysockets/baileys';

async function getYoutubePostImages(postUrl) {
    const response = await fetch(postUrl, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9'
        }
    });
    const html = await response.text();
    const matches = [...html.matchAll(/https:\/\/yt3\.ggpht\.com\/[a-zA-Z0-9%_=-]+/g)].map(m => m[0]);

    const filtered = [];
    for (const imgUrl of matches) {
        if (imgUrl.includes('ytc/')) continue;
        const cleanUrl = imgUrl.split('=')[0] + '=s0';
        if (!filtered.includes(cleanUrl)) {
            filtered.push(cleanUrl);
        }
    }
    return filtered;
}
export default {
    name: 'youtube',
    aliases: ['yt', 'ytv', 'ytdl'],

    async execute(ctx) {
        const { sock, m, from, args, prefix, command, fs, os, Carousel } = ctx;

        if (!args[0]) {
            return sock.sendMessage(from, {
                text: `⚠️ *Penggunaan Salah*\n\n*Contoh:*\n\`${prefix + command} https://youtu.be/xxxx\``
            }, { quoted: m });
        }

        let isNav = false;
        let navType = '';
        let page = 1;
        let url = args[0];

        const firstArg = args[0].toLowerCase();
        if (['next', 'prev', 'halaman', 'page'].includes(firstArg)) {
            isNav = true;
            navType = firstArg;
            url = args[1];
            page = parseInt(args[2]) || (firstArg === 'next' ? 2 : 1);
        }

        const audioKeywords = ['mp3', 'audio', 'aud', 'suara', 'sound', 'song'];
        const videoKeywords = ['mp4', 'video', 'vid'];

        let isAudio = false;
        let isVideo = false;

        if (!isNav) {
            if (audioKeywords.includes(args[0].toLowerCase())) {
                isAudio = true;
                url = args[1];
            } else if (videoKeywords.includes(args[0].toLowerCase())) {
                isVideo = true;
                url = args[1];
            }
        }

        if (!url || !/^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/.+/i.test(url)) {
            return sock.sendMessage(from, {
                text: `⚠️ *URL YouTube tidak valid.*`
            }, { quoted: m });
        }

        const isPostUrl = url.includes('/post/') || url.includes('/community');

        if (!isAudio && !isVideo && !isPostUrl && !isNav) {
            const imagePath = path.join(__dirname, '../assets/youtube.png');
            const imageBuffer = fs.readFileSync(imagePath);

            return await sock.sendButtonV2(from, {
                image: imageBuffer,
                subtitle: 'youtube',
                body: 'Silakan pilih format media yang ingin diunduh:',
                buttons: [
                    { id: `${prefix}${command} video ${url}`, text: 'Video 📹' },
                    { id: `${prefix}${command} audio ${url}`, text: 'Audio 🎵' }
                ]
            }, m);
        }

        const tempDir = path.join(os.tmpdir(), `ytdl_${Date.now()}`);
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

        const cookieCandidates = [
            path.join(process.cwd(), 'cookies.txt'),
            path.join(__dirname, '../cookies.txt'),
            path.join(__dirname, '../../cookies.txt')
        ];
        const cookiesPath = cookieCandidates.find(p => fs.existsSync(p));

        try {
            await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

            let images = [];
            let isPost = isPostUrl;

            if (isPost) {
                images = await getYoutubePostImages(url);
            } else {
                const infoOptions = {
                    dumpSingleJson: true,
                    ignoreNoFormatsError: true,
                    noWarnings: true,
                    noCheckCertificate: true,
                    jsRuntimes: 'node'
                };
                if (cookiesPath) infoOptions.cookies = cookiesPath;

                const info = await youtubeDl(url.trim(), infoOptions);

                if (info._type === 'playlist' || (info.thumbnails && !info.formats)) {
                    isPost = true;
                    const thumbnails = info.thumbnails || [];
                    images = thumbnails.filter(t => t.url).map(t => t.url);
                }
            }

            if (isPost) {
                if (!images.length) throw new Error('Slide/gambar tidak ditemukan pada postingan ini.');

                const limit = 10;
                const totalPages = Math.ceil(images.length / limit);
                page = Math.min(Math.max(1, page), totalPages);

                const startIndex = (page - 1) * limit;
                const endIndex = startIndex + limit;
                const currentImages = images.slice(startIndex, endIndex);

                if (!currentImages.length) throw new Error('Halaman slide tidak ditemukan.');

                const carousel = new Carousel(sock);

                for (let i = 0; i < currentImages.length; i++) {
                    const imgUrl = currentImages[i];
                    const media = await prepareWAMessageMedia({ image: { url: imgUrl } }, { upload: sock.waUploadToServer });
                    const isLastCard = i === currentImages.length - 1;

                    const buttons = [];
                    if (isLastCard) {
                        if (page > 1) {
                            buttons.push({
                                name: 'quick_reply',
                                buttonParamsJson: JSON.stringify({
                                    display_text: '⬅️ Halaman Prev',
                                    id: `${prefix}${command} prev ${url} ${page - 1}`
                                })
                            });
                        }
                        if (page < totalPages) {
                            buttons.push({
                                name: 'quick_reply',
                                buttonParamsJson: JSON.stringify({
                                    display_text: 'Halaman Next ➡️',
                                    id: `${prefix}${command} next ${url} ${page + 1}`
                                })
                            });
                        }
                    }

                    let tipsText = `Slide ${startIndex + i + 1} dari ${images.length}`;
                    if (totalPages > 1) {
                        tipsText += `\n\n💡 *Tips Navigasi:*`;
                        if (page < totalPages) tipsText += `\n• Next: \`${prefix}${command} next ${url} ${page + 1}\``;
                        if (page > 1) tipsText += `\n• Prev: \`${prefix}${command} prev ${url} ${page - 1}\``;
                    }

                    carousel.addCard({
                        header: {
                            hasMediaAttachment: true,
                            imageMessage: media.imageMessage
                        },
                        body: { text: tipsText },
                        footer: { text: `YouTube Slide • Hal ${page}/${totalPages}` },
                        nativeFlowMessage: { buttons }
                    });
                }

                await carousel.send(from, { quoted: m });
            } else {
                const targetExt = isAudio ? 'm4a' : 'mp4';
                const outputTemplate = path.join(tempDir, `%(title)s.${targetExt}`);

                const options = {
                    output: outputTemplate,
                    newline: true,
                    noWarnings: true,
                    noCheckCertificate: true,
                    concurrentFragments: 1,
                    jsRuntimes: 'node'
                };
                if (cookiesPath) options.cookies = cookiesPath;

                if (isAudio) {
                    options.format = 'ba[ext=m4a]/ba/b';
                    options.extractAudio = true;
                    options.audioFormat = 'm4a';
                } else {
                    options.format = 'bv*[vcodec^=avc]+ba[ext=m4a]/bv*+ba/b[ext=mp4]/b';
                    options.mergeOutputFormat = 'mp4';
                }

                await youtubeDl(url.trim(), options);

                const files = fs.readdirSync(tempDir);
                if (!files.length) throw new Error('File gagal diunduh atau tidak ditemukan.');

                const filePath = path.join(tempDir, files[0]);

                if (isAudio) {
                    await sock.sendMessage(from, {
                        audio: { url: filePath },
                        mimetype: 'audio/mp4',
                        ptt: false
                    }, { quoted: m });
                } else {
                    await sock.sendMessage(from, {
                        video: { url: filePath },
                        mimetype: 'video/mp4'
                    }, { quoted: m });
                }
            }

            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ Terjadi kesalahan: ${err.message}` }, { quoted: m });
        } finally {
            if (fs.existsSync(tempDir)) {
                fs.rmSync(tempDir, { recursive: true, force: true });
            }
        }
    }
};
