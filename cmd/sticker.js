import { sticker } from '../lib/sticker.js';

export default {
    name: 's',
    aliases: ['sticker'],
    async execute(ctx) {
        const { sock, from, m, args, unwrapMessage, downloadContentFromMessage } = ctx;

        const contextInfo = m.message?.extendedTextMessage?.contextInfo ||
                            m.message?.imageMessage?.contextInfo ||
                            m.message?.videoMessage?.contextInfo ||
                            m.message?.documentMessage?.contextInfo ||
                            m.message?.interactiveMessage?.header?.imageMessage?.contextInfo ||
                            m.message?.interactiveMessage?.header?.videoMessage?.contextInfo;

        let targetMessage = contextInfo?.quotedMessage ? unwrapMessage(contextInfo.quotedMessage) : unwrapMessage(m.message);

        const imageContent = targetMessage?.imageMessage || targetMessage?.interactiveMessage?.header?.imageMessage;
        const videoContent = targetMessage?.videoMessage || targetMessage?.interactiveMessage?.header?.videoMessage;
        const documentContent = targetMessage?.documentMessage;

        const mediaContent = imageContent || videoContent || documentContent;
        let type = imageContent ? 'image' : videoContent ? 'video' : documentContent ? 'document' : null;

        if (!mediaContent) {
            await sock.sendMessage(from, { text: '❌ Kirim/reply gambar, GIF, atau video pendek dengan `.s`.' }, { quoted: m });
            return;
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const stream = await downloadContentFromMessage(mediaContent, type);
            const chunks = [];
            for await (const chunk of stream) chunks.push(Buffer.from(chunk));
            const buffer = Buffer.concat(chunks);

            const isCrop = args.includes('-c') || args.includes('--crop');
            const filteredArgs = args.filter(a => a !== '-c' && a !== '--crop');

            const rawText = filteredArgs.join(' ').trim();
            const options = {};
            if (isCrop) {
                options.type = 'crop';
                options.forceFfmpeg = true;
            }
            if (rawText) {
                const [pack, author] = rawText.split('|').map(s => s.trim());
                if (pack) options.packname = pack;
                if (author !== undefined) options.author = author;
            }

            const stickerBuffer = await sticker(buffer, options);

            await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (stkErr) {
            console.error('[STICKER ERROR]', stkErr);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: '❌ Gagal membuat stiker.' }, { quoted: m });
        }
    }
};
