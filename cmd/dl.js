import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import path from 'path';
import fs from 'fs';
import os from 'os';
import axios from 'axios';
import __mod1__ from '../lib/ytdlp.js';
const { create } = __mod1__;
import { prepareWAMessageMedia } from '@whiskeysockets/baileys';
const youtubeDl = create('yt-dlp');

const TYPE_KEYWORDS = {
    video: 'video', vid: 'video', mp4: 'video',
    audio: 'audio', aud: 'audio', mp3: 'audio', music: 'audio', musik: 'audio', lagu: 'audio',
    image: 'image', img: 'image', photo: 'image', foto: 'image', gambar: 'image'
};

const DIRECT_MEDIA_EXT = /\.(mp4|mkv|webm|mov|avi|mp3|m4a|wav|ogg|opus|flac|jpg|jpeg|png|gif|webp|bmp|heic)$/i;

function detectSource(url) {
    if (/open\.spotify\.com\/track\//i.test(url)) return 'spotify';
    if (/^spotify:track:/i.test(url)) return 'spotify';
    if (/youtube\.com\/(post|community)\//i.test(url)) return 'ytpost';
    if (/youtu\.be\/post\//i.test(url)) return 'ytpost';
    if (/instagram\.com\/(p|reel|reels|tv)\//i.test(url)) return 'instagram';
    try {
        const u = new URL(url);
        if (DIRECT_MEDIA_EXT.test(u.pathname)) return 'direct';
    } catch {}
    return 'ytdlp';
}

function normalizeSpotifyUrl(url) {
    const m1 = url.match(/open\.spotify\.com\/track\/([A-Za-z0-9]+)/i);
    if (m1) return `https://open.spotify.com/track/${m1[1]}`;
    const m2 = url.match(/^spotify:track:([A-Za-z0-9]+)/i);
    if (m2) return `https://open.spotify.com/track/${m2[1]}`;
    return url;
}

async function downloadBuffer(url, referer) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };
    if (referer) headers.Referer = referer;
    const res = await axios.get(url, {
        headers,
        responseType: 'arraybuffer',
        timeout: 90000,
        maxContentLength: 100 * 1024 * 1024,
        maxBodyLength: 100 * 1024 * 1024,
        maxRedirects: 5
    });
    return Buffer.from(res.data);
}

async function handleSpotify(ctx, rawUrl) {
    const { sock, m, from } = ctx;
    const url = normalizeSpotifyUrl(rawUrl);

    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Origin: 'https://spotsaver.net',
        Referer: 'https://spotsaver.net/'
    };

    const metaRes = await axios.get('https://spotsaver.net/api/spotify/', {
        params: { url }, headers, timeout: 30000
    });
    const item = metaRes.data?.items?.[0];
    if (!item) throw new Error('Track Spotify tidak ditemukan.');

    const idRes = await axios.post('https://spotsaver.net/api/get-id/', {
        title: item.title, artist: item.artist
    }, {
        headers: { ...headers, 'Content-Type': 'application/json' }, timeout: 30000
    });
    const videoId = idRes.data?.videoId;
    if (!videoId) throw new Error('Video ID tidak ditemukan.');

    const dlRes = await axios.post('https://spotsaver.net/api/download/', {
        videoId, candidateIds: [], format: 'mp3',
        title: `${item.title} - ${item.artist}`, licenseKey: null
    }, {
        headers: { ...headers, 'Content-Type': 'application/json' }, timeout: 60000
    });

    const downloadUrl = dlRes.data?.url || dlRes.data?.download || dlRes.data?.downloadUrl ||
                        dlRes.data?.audio || dlRes.data?.result?.url || dlRes.data?.result?.download || null;
    if (!downloadUrl) throw new Error('URL audio tidak tersedia.');

    const title = item.title || 'Unknown Title';
    const artist = item.artist || 'Unknown Artist';
    const album = item.album || '-';
    const duration = item.duration || '-';
    const date = item.release_date || item.date || '-';
    const cover = item.cover || item.image || item.thumbnail || item.album?.cover || item.album?.image || null;

    const caption =
        `🎵 *${title}*\n` +
        `👤 Artis: ${artist}\n` +
        `💿 Album: ${album}\n` +
        `⏱️ Durasi: ${duration}\n` +
        `📅 Rilis: ${date}\n` +
        `🔗 Spotify: ${url}`;

    try {
        if (cover) {
            await sock.sendMessage(from, { image: { url: cover }, caption }, { quoted: m });
        } else {
            await sock.sendMessage(from, { text: caption }, { quoted: m });
        }
    } catch {
        await sock.sendMessage(from, { text: caption }, { quoted: m }).catch(() => {});
    }

    await sock.sendMessage(from, {
        audio: { url: downloadUrl },
        mimetype: 'audio/mpeg',
        fileName: `${title} - ${artist}.mp3`,
        ptt: false
    }, { quoted: m });
}

async function getYoutubePostImages(postUrl) {
    const response = await axios.get(postUrl, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9'
        },
        timeout: 30000
    });
    const html = String(response.data);
    const matches = [...html.matchAll(/https:\/\/yt3\.ggpht\.com\/[a-zA-Z0-9%_=-]+/g)].map(m => m[0]);
    const filtered = [];
    for (const imgUrl of matches) {
        if (imgUrl.includes('ytc/')) continue;
        const cleanUrl = imgUrl.split('=')[0] + '=s0';
        if (!filtered.includes(cleanUrl)) filtered.push(cleanUrl);
    }
    return filtered;
}

async function handleYtPost(ctx, url) {
    const { sock, m, from, Carousel } = ctx;
    const images = await getYoutubePostImages(url);
    if (!images.length) throw new Error('Gambar tidak ditemukan pada post ini.');

    const limit = Math.min(images.length, 10);
    const carousel = new Carousel(sock);

    for (let i = 0; i < limit; i++) {
        try {
            const media = await prepareWAMessageMedia(
                { image: { url: images[i] } },
                { upload: sock.waUploadToServer }
            );
            carousel.addCard({
                header: { hasMediaAttachment: true, imageMessage: media.imageMessage },
                body: { text: `🖼️ Gambar ${i + 1} dari ${images.length}` },
                footer: { text: 'YouTube Community' },
                nativeFlowMessage: { buttons: [] }
            });
        } catch (e) {
            console.error('[YTPOST IMG]', e.message);
        }
    }

    if (!carousel.cards || carousel.cards.length === 0) throw new Error('Semua gambar gagal diproses.');
    await carousel.send(from, { quoted: m });

    if (images.length > limit) {
        await sock.sendMessage(from, {
            text: `ℹ️ _Menampilkan ${limit} dari ${images.length} gambar. Sisanya tidak ditampilkan._`
        }, { quoted: m }).catch(() => {});
    }
}

async function extractInstagramMedia(url) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
    };

    const res = await axios.get(url, { headers, timeout: 30000, maxRedirects: 5 });
    const html = String(res.data);

    const media = [];
    const seen = new Set();

    const carouselStart = html.indexOf('"edge_sidecar_to_children"');

    if (carouselStart !== -1) {
        const carouselBlock = html.substring(carouselStart, carouselStart + 500000);
        const nodes = carouselBlock.split(/"node":\s*\{/).slice(1);

        for (const node of nodes) {
            const truncated = node.slice(0, 4000);
            const isVideo = /"is_video":\s*true/i.test(truncated);

            if (isVideo) {
                const vm = truncated.match(/"video_url":"([^"]+)"/);
                if (vm) {
                    try {
                        const u = JSON.parse(`"${vm[1]}"`);
                        if (!seen.has(u)) { seen.add(u); media.push({ type: 'video', url: u }); }
                    } catch {}
                }
            } else {
                const im = truncated.match(/"display_url":"([^"]+)"/);
                if (im) {
                    try {
                        const u = JSON.parse(`"${im[1]}"`);
                        if (!seen.has(u)) { seen.add(u); media.push({ type: 'image', url: u }); }
                    } catch {}
                }
            }

            if (media.length >= 20) break;
        }
    }

    if (!media.length) {
        const vm = html.match(/"video_url":"([^"]+?)"/);
        if (vm) {
            try { media.push({ type: 'video', url: JSON.parse(`"${vm[1]}"`) }); } catch {}
        }
        if (!media.length) {
            const im = html.match(/"display_url":"([^"]+?)"/);
            if (im) {
                try { media.push({ type: 'image', url: JSON.parse(`"${im[1]}"`) }); } catch {}
            }
        }
    }

    return media;
}

async function handleInstagram(ctx, url) {
    const { sock, m, from } = ctx;

    const medias = await extractInstagramMedia(url);

    if (!medias.length) {
        console.log('[IG] Extractor empty, fallback to yt-dlp...');
        return handleYtDlp(ctx, url, 'video');
    }

    const total = medias.length;
    console.log(`[IG] Found ${total} media(s)`);

    if (total > 1) {
        await sock.sendMessage(from, {
            text: `📸 *Instagram Post*\nDitemukan *${total}* media. Mengunduh...`
        }, { quoted: m }).catch(() => {});
    }

    let sent = 0;
    let failed = 0;

    for (let i = 0; i < total; i++) {
        const item = medias[i];
        const label = total > 1 ? ` _(${i + 1}/${total})_` : '';

        try {
            if (i > 0) await new Promise(r => setTimeout(r, 400));

            const buffer = await downloadBuffer(item.url, 'https://www.instagram.com/');
            if (!buffer || buffer.length === 0) throw new Error('Buffer kosong.');

            if (item.type === 'video') {
                await sock.sendMessage(from, {
                    video: buffer,
                    mimetype: 'video/mp4',
                    caption: `🎬${label}`
                }, { quoted: i === 0 ? m : undefined });
            } else {
                await sock.sendMessage(from, {
                    image: buffer,
                    caption: `🖼️${label}`
                }, { quoted: i === 0 ? m : undefined });
            }
            sent++;
        } catch (e) {
            console.error(`[IG MEDIA ${i + 1}]`, e.message);
            failed++;
        }
    }

    if (failed > 0) {
        await sock.sendMessage(from, {
            text: `✅ *Terkirim:* ${sent}\n❌ *Gagal:* ${failed}`
        }).catch(() => {});
    }
}

async function handleDirect(ctx, url) {
    const { sock, m, from } = ctx;
    const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' };

    let contentType = '';
    let contentLength = 0;
    try {
        const headRes = await axios.head(url, { headers: HEADERS, timeout: 20000, maxRedirects: 5, validateStatus: s => s < 500 });
        contentType = String(headRes.headers['content-type'] || '').split(';')[0].trim();
        contentLength = parseInt(headRes.headers['content-length'] || '0', 10);
    } catch (e) {
        console.warn('[DIRECT HEAD FAIL]', e.message);
    }

    if (contentLength > 100 * 1024 * 1024) {
        throw new Error(`File terlalu besar (${(contentLength / 1024 / 1024).toFixed(1)} MB). Maksimal 100 MB.`);
    }

    const tempDir = path.join(os.tmpdir(), `dl_direct_${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });

    try {
        let fileName = 'file';
        try {
            const parsed = new URL(url);
            fileName = decodeURIComponent(parsed.pathname.split('/').pop() || 'file');
        } catch {}
        if (!fileName || fileName === '/') fileName = 'file';
        if (!path.extname(fileName)) {
            const ext = contentType.split('/')[1]?.split('+')[0]?.split(';')[0] || 'bin';
            fileName += `.${ext}`;
        }
        fileName = fileName.replace(/[^\w.\-]/g, '_');

        const filePath = path.join(tempDir, fileName);
        const res = await axios.get(url, {
            responseType: 'stream', headers: HEADERS, timeout: 120000,
            maxContentLength: 150 * 1024 * 1024, maxBodyLength: 150 * 1024 * 1024, maxRedirects: 5
        });

        if (!contentType) contentType = String(res.headers['content-type'] || '').split(';')[0].trim();

        await new Promise((resolve, reject) => {
            const writer = fs.createWriteStream(filePath);
            res.data.pipe(writer);
            writer.on('finish', resolve);
            writer.on('error', reject);
            res.data.on('error', reject);
        });

        if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) throw new Error('File kosong / gagal diunduh.');

        if (/^image\//i.test(contentType)) {
            await sock.sendMessage(from, { image: fs.readFileSync(filePath), caption: `🖼️ ${fileName}` }, { quoted: m });
        } else if (/^video\//i.test(contentType)) {
            await sock.sendMessage(from, { video: fs.readFileSync(filePath), caption: `🎬 ${fileName}`, mimetype: contentType || 'video/mp4' }, { quoted: m });
        } else if (/^audio\//i.test(contentType)) {
            await sock.sendMessage(from, { audio: fs.readFileSync(filePath), mimetype: contentType || 'audio/mpeg', ptt: false }, { quoted: m });
        } else {
            await sock.sendMessage(from, { document: fs.readFileSync(filePath), fileName, mimetype: contentType || 'application/octet-stream' }, { quoted: m });
        }
    } finally {
        setTimeout(() => { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} }, 30000);
    }
}

async function handleYtDlp(ctx, url, type) {
    const { sock, m, from } = ctx;
    const tempDir = path.join(os.tmpdir(), `dl_cmd_${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });

    try {
        let title = '';
        try {
            const info = await youtubeDl(url, {
                dumpSingleJson: true, noWarnings: true, noCheckCertificate: true,
                jsRuntimes: 'node'
            });
            title = info.title || '';
        } catch {}

        const outputTemplate = path.join(tempDir, '%(title).80s.%(ext)s');

        const options = {
            output: outputTemplate, noWarnings: true, noCheckCertificate: true,
            noPlaylist: true, concurrentFragments: 8, jsRuntimes: 'node', retries: 3
        };
        if (type === 'audio') {
            options.format = 'ba[ext=m4a]/ba';
            options.extractAudio = true;
            options.audioFormat = 'm4a';
        } else if (type === 'image') {
            options.format = 'best';
        } else {
            options.format = 'bv*[vcodec^=avc]+ba[ext=m4a]/b[ext=mp4]/best';
            options.mergeOutputFormat = 'mp4';
        }

        await youtubeDl(url, options);

        let files = fs.readdirSync(tempDir).filter(f => !f.endsWith('.part') && !f.endsWith('.ytdl'));

        if (type === 'audio') {
            const f = files.find(x => /\.(m4a|mp3|webm|opus|aac|ogg)$/i.test(x));
            if (f) files = [f];
        } else if (type === 'video') {
            const f = files.find(x => /\.(mp4|mkv|webm|mov|avi)$/i.test(x));
            if (f) files = [f];
        } else if (type === 'image') {
            const f = files.find(x => /\.(jpg|jpeg|png|webp|gif)$/i.test(x));
            if (f) files = [f];
        }

        if (!files.length) throw new Error('File gagal diunduh / tidak ditemukan.');

        const filePath = path.join(tempDir, files[0]);
        const ext = path.extname(filePath).toLowerCase();

        if (type === 'audio') {
            await sock.sendMessage(from, {
                audio: { url: filePath }, mimetype: 'audio/mp4', ptt: false,
                fileName: title ? `${title}.m4a` : 'audio.m4a'
            }, { quoted: m });
        } else if (type === 'image' || /\.(jpg|jpeg|png|webp|gif)$/i.test(ext)) {
            await sock.sendMessage(from, { image: { url: filePath }, caption: title ? `🖼️ ${title}` : undefined }, { quoted: m });
        } else {
            await sock.sendMessage(from, { video: { url: filePath }, caption: title ? `🎬 ${title}` : undefined, mimetype: 'video/mp4' }, { quoted: m });
        }
    } finally {
        setTimeout(() => { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} }, 30000);
    }
}

export default {
    name: 'dl',
    aliases: ['download', 'dlmedia'],

    async execute(ctx) {
        const { sock, m, from, args, prefix, command } = ctx;

        let type = 'video';
        let url = '';
        const restArgs = [...args];

        if (restArgs.length > 0 && TYPE_KEYWORDS[restArgs[0].toLowerCase()]) {
            type = TYPE_KEYWORDS[restArgs[0].toLowerCase()];
            restArgs.shift();
        }

        for (const arg of restArgs) {
            if (/^(https?:\/\/|spotify:track:)/i.test(arg)) { url = arg; break; }
        }

        if (!url && m.quoted?.body) {
            const match = m.quoted.body.match(/(https?:\/\/[^\s]+|spotify:track:[A-Za-z0-9]+)/i);
            if (match) url = match[0];
        }

        if (!url) {
            const match = (m.body || '').match(/(https?:\/\/[^\s]+|spotify:track:[A-Za-z0-9]+)/i);
            if (match) url = match[0];
        }

        if (!url) {
            return m.reply(
                `❌ *Cara pakai:*\n\n` +
                `• \`${prefix}${command} <url>\`\n` +
                `• \`${prefix}${command} video <url>\`\n` +
                `• \`${prefix}${command} audio <url>\`\n` +
                `• \`${prefix}${command} image <url>\`\n\n` +
                `*Didukung:*\n` +
                `🎬 dapat mengunduh media TikTok/IG/YT/FB/Spotify/dll\n\n` +
                `_Atau reply pesan berisi URL dengan \`${prefix}${command}\`._`
            );
        }

        try { await sock.sendMessage(from, { react: { text: '⌛', key: m.key } }); } catch {}

        try {
            const source = detectSource(url);
            console.log(`[DL] ${source} → ${url.slice(0, 80)}`);

            if (source === 'spotify') {
                await handleSpotify(ctx, url);
            } else if (source === 'ytpost') {
                await handleYtPost(ctx, url);
            } else if (source === 'instagram') {
                await handleInstagram(ctx, url);
            } else if (source === 'direct') {
                await handleDirect(ctx, url);
            } else {
                try {
                    await handleYtDlp(ctx, url, type);
                } catch (err) {
                    if (/unsupported url|unable to extract|no video formats/i.test(String(err.message))) {
                        console.log('[DL] yt-dlp failed, trying direct URL fallback...');
                        await handleDirect(ctx, url);
                    } else {
                        throw err;
                    }
                }
            }

            try { await sock.sendMessage(from, { react: { text: '✅', key: m.key } }); } catch {}
        } catch (err) {
            console.error('[DL CMD]', err?.message || err);
            try { await sock.sendMessage(from, { react: { text: '❌', key: m.key } }); } catch {}
            await m.reply(`❌ *Gagal mengunduh:*\n${err.message}`).catch(() => {});
        } finally {
            setTimeout(async () => {
                try { await sock.sendMessage(from, { react: { text: '', key: m.key } }); } catch {}
            }, 2000);
        }
    }
};
