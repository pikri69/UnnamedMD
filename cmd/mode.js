export default {
    name: 'self',
    aliases: ['public'],
    async execute(ctx) {
        const { sock, from, m, command, isOwner, setMode } = ctx;

        if (!isOwner) {
            return;
        }

        if (command === 'self') {
            setMode('self');
            await sock.sendMessage(from, { text: 'Mode bot berhasil diubah ke *SELF*' }, { quoted: m });
        } else if (command === 'public') {
            setMode('public');
            await sock.sendMessage(from, { text: 'Mode bot berhasil diubah ke *PUBLIC*' }, { quoted: m });
        }
    }
};
