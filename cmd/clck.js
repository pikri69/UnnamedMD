export default {
    name: 'clck',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, args, unwrapMessage } = ctx;

        let targetUrl = args[0];
        const contextInfo = m.message.extendedTextMessage?.contextInfo;

        if (!targetUrl && contextInfo?.quotedMessage) {
            const qMsg = unwrapMessage(contextInfo.quotedMessage);
            targetUrl = qMsg?.conversation || qMsg?.extendedTextMessage?.text;
        }

        if (!targetUrl || !targetUrl.startsWith('http')) {
            await sock.sendMessage(from, { text: '❌ Masukkan link URL yang valid.\n\nContoh: `.clck https://google.com`' }, { quoted: m });
            return;
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const shortRes = await fetch(`https://clck.ru/--?url=${encodeURIComponent(targetUrl)}`);
            const shortUrl = await shortRes.text();
            await sock.sendMessage(from, { text: `🔗 *Link Pendek:*\n${shortUrl}` }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (shortErr) {
            console.error('[CLCK ERROR]', shortErr);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: '❌ Gagal memendekkan link.' }, { quoted: m });
        }
    }
};
