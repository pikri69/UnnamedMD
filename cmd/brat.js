import { sticker } from '../lib/sticker.js';

async function getBratBuffer(text, axios) {
    const encoded = encodeURIComponent(text);
    const apis = [
        `https://aqul-brat.hf.space/api/brat?text=${encoded}`,
        `https://api.vreden.web.id/api/brat?text=${encoded}`,
        `https://api.agatz.xyz/api/brat?q=${encoded}`,
        `https://aemt.me/brat?text=${encoded}`,
        `https://widipe.com/brat?text=${encoded}`
    ];
    for (const url of apis) {
        try {
            const wsrvUrl = `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=webp&w=512&h=512&fit=contain`;
            const res = await axios.get(wsrvUrl, { responseType: 'arraybuffer', timeout: 8000 });
            if (res.data && res.data.length > 0) return Buffer.from(res.data);
        } catch {}
        try {
            const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 8000 });
            if (res.data && res.data.length > 0) return Buffer.from(res.data);
        } catch {}
    }
    throw new Error('Semua server API Brat sedang mengalami gangguan atau limit.');
}

export default {
    name: 'brat',
    aliases: ['tes'],
    async execute(ctx) {
        const { sock, from, m, args, axios } = ctx;
        const text = args.join(' ').trim();
        if (!text) {
            await sock.sendMessage(from, { text: '❌ Masukkan teksnya!\n\nContoh: `.brat halo`' }, { quoted: m });
            return;
        }
        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });
        try {
            const webpBuf = await getBratBuffer(text, axios);
            const stickerBuf = await sticker(webpBuf);
            await sock.sendMessage(from, { sticker: stickerBuf }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            console.error('[BRAT ERROR]', err);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ ${err.message}` }, { quoted: m });
        }
    }
};