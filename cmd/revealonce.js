export default {
    name: 'rvo',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, unwrapMessage, downloadContentFromMessage } = ctx;

        console.log(`[RVO] Command diterima dari: ${from}`);
        const contextInfo = m.message.extendedTextMessage?.contextInfo;

        if (!contextInfo) {
            /*await sock.sendMessage(
                from,
                { text: '❌ Gunakan `.rvo` dengan cara *reply/balas* foto, video, atau audio View Once.' },
                { quoted: m }
            );*/
            return;
        }

        let quotedMessage = contextInfo.quotedMessage;

        if (!quotedMessage) {
            /*await sock.sendMessage(
                from,
                { text: '❌ Kamu belum me-reply pesan View Once.\n\nReply foto/video/audio View Once lalu ketik `.rvo`.' },
                { quoted: m }
            );*/
            return;
        }

        const mediaContainer = unwrapMessage(quotedMessage);

        if (!mediaContainer) {
            /*await sock.sendMessage(
                from,
                { text: '❌ Struktur pesan tidak dapat dibaca.' },
                { quoted: m }
            );*/
            return;
        }

        let mediaType = null;
        let mediaContent = null;

        if (mediaContainer.imageMessage) {
            mediaType = 'imageMessage';
            mediaContent = mediaContainer.imageMessage;
        } else if (mediaContainer.videoMessage) {
            mediaType = 'videoMessage';
            mediaContent = mediaContainer.videoMessage;
        } else if (mediaContainer.audioMessage) {
            mediaType = 'audioMessage';
            mediaContent = mediaContainer.audioMessage;
        }

        if (!mediaType || !mediaContent) {
            /*await sock.sendMessage(
                from,
                { text: '❌ Pesan yang kamu reply bukan foto/video/audio View Once yang didukung.' },
                { quoted: m }
            );*/
            return;
        }

        const hasViewOnceWrapper = Boolean(
            quotedMessage.viewOnceMessage ||
            quotedMessage.viewOnceMessageV2 ||
            quotedMessage.viewOnceMessageV2Extension
        );

        const hasViewOnceFlag = mediaContent.viewOnce === true;
        const isViewOnce = hasViewOnceWrapper || hasViewOnceFlag;

        if (!isViewOnce) {
            /*await sock.sendMessage(
                from,
                { text: '⚠️ Media yang kamu reply bukan pesan View Once.' },
                { quoted: m }
            );*/
            return;
        }

        const isImage = mediaType === 'imageMessage';
        const isVideo = mediaType === 'videoMessage';
        const isAudio = mediaType === 'audioMessage';

        const downloadType = isImage ? 'image' : (isVideo ? 'video' : 'audio');

        console.log(`[RVO] Tipe media: ${downloadType}`);

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        let stream;
        try {
            stream = await downloadContentFromMessage(mediaContent, downloadType);
        } catch (downloadError) {
            console.error('[RVO DOWNLOAD ERROR]', downloadError);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            /*await sock.sendMessage(
                from,
                { text: '❌ Gagal mengunduh media View Once.\n\nKemungkinan media sudah tidak tersedia di server WhatsApp.' },
                { quoted: m }
            );*/
            return;
        }

        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(Buffer.from(chunk));
        }

        const buffer = Buffer.concat(chunks);

        if (!buffer || buffer.length === 0) {
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(
                from,
                { text: '❌ Media berhasil dibaca tetapi datanya kosong.' },
                { quoted: m }
            );
            return;
        }

        console.log(`[RVO] Download selesai: ${buffer.length} bytes`);

        const originalCaption = mediaContent.caption || '';
        let caption = '*Caption:*';
        if (originalCaption) {
            caption += '\n\n' + originalCaption;
        }

        if (isImage) {
            await sock.sendMessage(
                from,
                { image: buffer, caption: caption },
                { quoted: m }
            );
            console.log('[RVO] Foto berhasil dikirim ulang.');
        } else if (isVideo) {
            await sock.sendMessage(
                from,
                { video: buffer, caption: caption },
                { quoted: m }
            );
            console.log('[RVO] Video berhasil dikirim ulang.');
        } else if (isAudio) {
            await sock.sendMessage(
                from,
                {
                    audio: buffer,
                    mimetype: mediaContent.mimetype || 'audio/mp4',
                    ptt: Boolean(mediaContent.ptt)
                },
                { quoted: m }
            );
            if (originalCaption) {
                /*await sock.sendMessage(
                    from,
                    { text: `🔓 *View Once Audio Dibuka*\n\n📝 *Caption asli:*\n${originalCaption}` },
                    { quoted: m }
                );*/
            }
            console.log('[RVO] Audio berhasil dikirim ulang.');
        }

        await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
    }
};
