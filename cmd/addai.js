export default {
    name: 'addai',
    aliases: [],

    async execute(ctx) {
        const { sock, m, args } = ctx;

        try {
            const target = args?.[0]?.trim();
            const groupJid = target ? (target.includes('@') ? target : `${target}@g.us`) : m.chat;

            if (!groupJid.endsWith('@g.us')) {
                return await m.reply('Command ini hanya untuk grup atau sertakan JID grup (contoh: .addai 12340...@g.us)');
            }

            await sock.groupParticipantsUpdate(
                groupJid,
                ['867051314767696@bot'],
                'add'
            );
        } catch (e) {
            console.error(e);
            await m.reply(String(e?.stack || e));
        }
    }
};
