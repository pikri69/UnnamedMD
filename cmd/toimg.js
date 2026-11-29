export default {
    name: 'toimg',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, unwrapMessage, downloadContentFromMessage, sharp } = ctx;

        const contextInfo = m.message.extendedTextMessage?.contextInfo;
        let targetMessage = contextInfo?.quotedMessage ? unwrapMessage(contextInfo.quotedMessage) : null;

        const stickerContent = targetMessage?.stickerMessage;
        if (!stickerContent) {
            await sock.sendMessage(from, { text: '❌ Reply stiker yang ingin diubah menjadi gambar dengan ketik `.toimg`.' }, { quoted: m });
            return;
        }

        // await sock.sendMessage(from, { text: '⏳ Mengubah stiker ke foto...' }, { quoted: m });
        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const stream = await downloadContentFromMessage(stickerContent, 'sticker');
            const chunks = [];
            for await (const chunk of stream) chunks.push(Buffer.from(chunk));
            const buffer = Buffer.concat(chunks);
            const imageBuffer = await sharp(buffer, { page: 0 }).png().toBuffer();

            if (typeof sock.refreshMediaConn === 'function') {
                await sock.refreshMediaConn(true).catch(() => {});
            }

            await sock.sendMessage(from, { image: imageBuffer, caption: '✨ *Stiker berhasil diubah menjadi foto*' }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (toimgErr) {
            console.error('[TOIMG ERROR]', toimgErr);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: '❌ Gagal mengubah stiker menjadi foto.' }, { quoted: m });
        }
    }
};
