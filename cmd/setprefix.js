export default {
    name: 'setp',
    aliases: ['setpx', 'setprx', 'setprefix', 'prefix'],

    async execute(ctx) {
        const { sock, m, from, args, prefix, isOwner, settings, saveSettings } = ctx;

        if (!isOwner) {
            return sock.sendMessage(from, {
                text: '❌ Fitur ini hanya dapat digunakan oleh Owner bot.'
            }, { quoted: m });
        }

        const currentPrefixes = settings.prefixes || ['.', '!', '/', '#'];
        const isNoPrefix = settings.noPrefix || false;

        if (!args[0]) {
            const listPrefix = currentPrefixes.join(' ');
            return sock.sendMessage(from, {
                text: `⚙️ *PENGATURAN PREFIX BOT*\n\n` +
                      `• Prefix Aktif: \`${listPrefix}\`\n` +
                      `• Mode No-Prefix: \`${isNoPrefix ? 'AKTIF (ON)' : 'MATI (OFF)'}\`\n\n` +
                      `*Cara Penggunaan:*\n` +
                      `• Ubah Prefix: \`${prefix}setp . ! / #\`\n` +
                      `• Aktifkan No-Prefix: \`${prefix}setp noprefix on\`\n` +
                      `• Matikan No-Prefix: \`${prefix}setp noprefix off\``
            }, { quoted: m });
        }

        const option = args[0].toLowerCase();

        if (option === 'noprefix' || option === 'nopref') {
            const status = args[1]?.toLowerCase();
            if (status === 'on' || status === '1' || status === 'true') {
                settings.noPrefix = true;
                await saveSettings(settings);
                return sock.sendMessage(from, { text: '✅ Mode *No-Prefix* berhasil **DIAKTIFKAN**. Bot sekarang bisa merespon command tanpa prefix.' }, { quoted: m });
            } else if (status === 'off' || status === '0' || status === 'false') {
                settings.noPrefix = false;
                await saveSettings(settings);
                return sock.sendMessage(from, { text: '✅ Mode *No-Prefix* berhasil **DIMATIKAN**. Bot hanya merespon command dengan prefix resmi.' }, { quoted: m });
            } else {
                return sock.sendMessage(from, { text: `⚠️ Gunakan: \`${prefix}setp noprefix on\` atau \`${prefix}setp noprefix off\`` }, { quoted: m });
            }
        }

        const newPrefixes = args.map(p => p.trim()).filter(Boolean);
        settings.prefixes = newPrefixes;
        await saveSettings(settings);

        return sock.sendMessage(from, {
            text: `✅ *Prefix Berhasil Diperbarui*\n\nPrefix baru: \`${newPrefixes.join(' ')}\``
        }, { quoted: m });
    }
};
