export default {
    name: 'namacmd',
    aliases: ['alias1', 'alias2'],

    // Eksekusi Utama (Wajib: name & execute harus ada agar terbaca autoReload)
    async execute(ctx) {
        // Variabel yang tersedia di ctx (dari index.js):
        // Pesan & Pengirim : sock, m, from, sender, senderNum, isOwner, body, prefix, command, args
        // State & Kontrol  : totalHits, commandHits, botStartTime, mode, settings, saveSettings, setMode, sleep
        // Utilitas         : unwrapMessage, runtime, formatMB, formatMb
        // Library/Module   : axios, downloadContentFromMessage, baileysPkg, baileys, os, fs, sharp
        // Konstanta & UI   : OWNER_NAME, BOT_NAME, READ_MORE, BROWSER_TYPE,
        //                    AIRich, Button, ButtonV2, Carousel, Toolkit, afterRead, dmsg
        //
        // Properti & helper pada `m` (serializeMessage):
        // m.id, m.chat, m.isGroup, m.fromMe, m.sender, m.senderNum, m.pushName,
        // m.type, m.body, m.msg, m.mentionedJid,
        // m.isImage, m.isVideo, m.isSticker, m.isAudio, m.isDocument, m.isMedia,
        // m.download(), m.reply(text, options), m.react(emoji)
        // m.quoted -> { id, sender, senderNum, type, msg, message, body, mime,
        //               isImage, isVideo, isSticker, isAudio, isDocument, download() }

        const { sock, m, from, args, prefix, command, isOwner } = ctx;

        try {
            const text = args.join(' ').trim();
            if (!text) {
                return await m.reply(`Contoh penggunaan: *${prefix}${command}* <teks>`);
            }

            await m.react('⏳');

            // Tulis logika perintah di sini
            await sock.sendMessage(from, { text }, { quoted: m });

            await m.react('✅');
        } catch (err) {
            console.error(`[${command.toUpperCase()} ERROR]`, err);
            await m.react('❌');
            await m.reply(`❌ Terjadi kesalahan: ${err.message}`);
        }
    }
};
