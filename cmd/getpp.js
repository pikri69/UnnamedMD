export default {
    name: 'getpp',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, sender, args } = ctx;

        const contextInfo = m.message.extendedTextMessage?.contextInfo || m.message.imageMessage?.contextInfo;
        let targetJid = null;

        if (contextInfo?.mentionedJid && contextInfo.mentionedJid.length > 0) {
            targetJid = contextInfo.mentionedJid[0];
        } else if (contextInfo?.participant) {
            targetJid = contextInfo.participant;
        } else if (args[0]) {
            let input = args[0].trim();
            if (input.endsWith('@s.whatsapp.net') || input.endsWith('@lid')) {
                targetJid = input;
            } else {
                let cleanNum = input.replace(/[^0-9]/g, '');
                if (cleanNum.startsWith('0')) cleanNum = '62' + cleanNum.slice(1);
                if (cleanNum) targetJid = cleanNum + '@s.whatsapp.net';
            }
        }

        if (!targetJid) targetJid = sender;

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const ppUrl = await sock.profilePictureUrl(targetJid, 'image');
            if (ppUrl) {
                await sock.sendMessage(
                    from,
                    {
                        image: { url: ppUrl },
                        caption: `🖼️ *Foto Profil:* @${targetJid.split('@')[0]}\n🔗 *URL:* ${ppUrl}`,
                        mentions: [targetJid]
                    },
                    { quoted: m }
                );
                await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
            } else {
                await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
                await sock.sendMessage(from, { text: '❌ Tidak dapat mengambil foto profil.' }, { quoted: m });
            }
        } catch (ppErr) {
            console.error('[GETPP ERROR]', ppErr);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: '❌ Gagal mengambil foto profil.' }, { quoted: m });
        }
    }
};
