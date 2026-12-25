export default {
    name: 'qc',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, sender, senderNum, args, axios, sharp, contactMap } = ctx;

        const themes = ['white', 'green'];
        let theme;
        let textArgs = [...args];

        if (textArgs[0] && themes.includes(textArgs[0].toLowerCase())) {
            theme = textArgs.shift().toLowerCase();
        }

        const inputText = textArgs.join(' ').trim();
        const targetJid = m.quoted
            ? (m.quoted.sender || (m.quoted.fromMe ? sender : (!m.isGroup ? from : sender)))
            : sender;
        let targetNum = m.quoted?.senderNum || targetJid?.split('@')[0]?.split(':')[0] || senderNum;
        const text = inputText || m.quoted?.body || '';

        if (!text) {
            return m.reply('❌ Masukkan teks atau reply pesan yang ingin dijadikan quote.\nContoh: *.qc white halo semua*');
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const botNum = sock.user?.id?.split(':')[0]?.split('@')[0] || '';
            const botLidNum = sock.user?.lid?.split(':')[0]?.split('@')[0] || '';
            const isSelf = !m.quoted || !!(
                m.quoted.fromMe ||
                targetJid === sender ||
                (targetNum && (targetNum === botNum || targetNum === botLidNum))
            );

            const pickContactName = (jid) => {
                if (!jid) return null;
                const cleanJid = jid.includes(':') ? `${jid.split(':')[0]}@${jid.split('@')[1]}` : jid;
                const c = contactMap?.get(jid) || contactMap?.get(cleanJid);
                return c?.name || c?.notify || sock.chats?.[jid]?.name || sock.chats?.[jid]?.notify || null;
            };

            let resolvedPnJid = null;
            if (!isSelf && targetJid?.endsWith('@lid')) {
                try {
                    resolvedPnJid = await sock.signalRepository?.lidMapping?.getPNForLID(targetJid);
                } catch {}
            }
            if (resolvedPnJid) {
                targetNum = resolvedPnJid.split('@')[0]?.split(':')[0] || targetNum;
            }

            let name = '';
            if (isSelf) {
                if (botNum) targetNum = botNum;
                name = sock.user?.name
                    || sock.user?.verifiedName
                    || (m.fromMe ? m.rawPushName : '')
                    || pickContactName(sender)
                    || pickContactName(targetJid)
                    || botNum
                    || 'User';
            } else {
                name = pickContactName(targetJid)
                    || pickContactName(resolvedPnJid)
                    || (targetNum ? pickContactName(`${targetNum}@s.whatsapp.net`) : null)
                    || (!m.isGroup ? pickContactName(from) : null)
                    || targetNum
                    || 'User';
            }

            let avatar = '';
            const ppCandidates = [...new Set([
                resolvedPnJid ? `${resolvedPnJid.split('@')[0].split(':')[0]}@s.whatsapp.net` : '',
                targetNum ? `${targetNum}@s.whatsapp.net` : '',
                targetJid
            ].filter(Boolean))];

            for (const jid of ppCandidates) {
                try {
                    const ppUrl = await sock.profilePictureUrl(jid, 'image');
                    if (ppUrl) {
                        avatar = ppUrl;
                        break;
                    }
                } catch {}
            }

            const params = {
                username,
                text,
                avatar
            };
            if (theme) params.theme = theme;

            const { data } = await axios.get('https://pikri69.vercel.app/api/qc', {
                params,
                responseType: 'arraybuffer'
            });

            const webp = await sharp(Buffer.from(data)).webp().toBuffer();
            await sock.sendMessage(from, { sticker: webp }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            console.error('[QC ERROR]', err);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await m.reply('❌ Gagal membuat stiker quote.');
        }
    }
};
