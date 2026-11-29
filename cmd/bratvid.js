import { sticker } from '../lib/sticker.js';

function isWebpBuffer(buffer) {
    return buffer && buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
}

async function getBratVidBuffer(text, axios, delayMs = 600) {
    const headers = { 'User-Agent': 'Mozilla/5.0', 'Accept': '*/*' };
    try {
        const resSiputzx = await axios.post(
            'https://api.siputzx.my.id/api/m/brat',
            { text, isAnimated: true, delay: delayMs },
            { headers: { ...headers, 'Content-Type': 'application/json' }, responseType: 'arraybuffer', timeout: 30000 }
        );
        const buffer = Buffer.from(resSiputzx.data);
        if (isWebpBuffer(buffer)) return buffer;
        const str = buffer.toString('utf8');
        if (str.startsWith('{')) {
            const json = JSON.parse(str);
            const videoUrl = json.result || json.url || json.data || json.video || json.file || json.mp4;
            if (videoUrl && typeof videoUrl === 'string' && videoUrl.startsWith('http')) {
                const videoRes = await axios.get(videoUrl, { headers, responseType: 'arraybuffer', timeout: 30000 });
                return Buffer.from(videoRes.data);
            }
        } else if (buffer.length > 100) {
            return buffer;
        }
    } catch (e) {
        console.error('[SIPUTZX POST ERROR]', e.message);
    }
    try {
        const urlGet = `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(text)}&isAnimated=true&delay=${delayMs}`;
        const resGet = await axios.get(urlGet, { headers, responseType: 'arraybuffer', timeout: 30000 });
        const buffer = Buffer.from(resGet.data);
        if (isWebpBuffer(buffer)) return buffer;
        const str = buffer.toString('utf8');
        if (str.startsWith('{')) {
            const json = JSON.parse(str);
            const videoUrl = json.result || json.url || json.data || json.video || json.file || json.mp4;
            if (videoUrl && typeof videoUrl === 'string' && videoUrl.startsWith('http')) {
                const videoRes = await axios.get(videoUrl, { headers, responseType: 'arraybuffer', timeout: 30000 });
                return Buffer.from(videoRes.data);
            }
        } else if (buffer.length > 100) {
            return buffer;
        }
    } catch (e) {
        console.error('[SIPUTZX GET ERROR]', e.message);
    }
    try {
        const params = new URLSearchParams({ text, delay: delayMs.toString(), apikey: 'FreeLimit' });
        const url = `https://api.skylow.dpdns.org/api/maker/bratvid?${params.toString()}`;
        const resSkylow = await axios.get(url, { headers, responseType: 'arraybuffer', timeout: 30000 });
        const buffer = Buffer.from(resSkylow.data);
        if (isWebpBuffer(buffer)) return buffer;
        const str = buffer.toString('utf8');
        if (str.startsWith('{')) {
            const json = JSON.parse(str);
            const videoUrl = json.result || json.url || json.data || json.video || json.file;
            if (videoUrl && typeof videoUrl === 'string' && videoUrl.startsWith('http')) {
                const videoRes = await axios.get(videoUrl, { headers, responseType: 'arraybuffer', timeout: 30000 });
                return Buffer.from(videoRes.data);
            }
        } else if (buffer.length > 100) {
            return buffer;
        }
    } catch (e) {
        console.error('[SKYLOW GET ERROR]', e.message);
    }
    throw new Error('Gagal memproses media dari seluruh server BratVid.');
}

export default {
    name: 'bratvid',
    aliases: ['tess', 'bratgif', 'tesvid'],
    async execute(ctx) {
        const { sock, from, m, args, axios } = ctx;
        const text = args.join(' ').trim();
        if (!text) {
            await sock.sendMessage(from, { text: '❌ Masukkan teksnya!\n\nContoh: `.bratvid halo`' }, { quoted: m });
            return;
        }
        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });
        try {
            const delayMs = 500;
            const rawBuffer = await getBratVidBuffer(text, axios, delayMs);
            const fps = Math.max(1, 1000 / delayMs);
            const stickerBuf = await sticker(rawBuffer, {
                fps,
                forceFfmpeg: true,
                trimLastFrame: true,
                maxFrameDelayMs: delayMs
            });
            await sock.sendMessage(from, { sticker: stickerBuf }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            console.error('[BRATVID ERROR]', err);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ ${err.message}` }, { quoted: m });
        }
    }
};
