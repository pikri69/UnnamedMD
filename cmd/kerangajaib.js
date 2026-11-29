export default {
    name: 'kerang',
    aliases: ['kerangajaib'],
    async execute(ctx) {
        const { sock, m, from, args } = ctx;
        const text = args.join(' ');

        if (!text) {
            return sock.sendMessage(from, { 
                text: '🐚 *Kerang Ajaib:* Berikan pertanyaan!\n\nContoh: `.kerang apakah aku harus makan sekarang?`' 
            }, { quoted: m });
        }

        const answers = [
            'Mungkin.',
            'Tidak.',
            'Ya.',
            'Coba tanya lagi.',
            'Tidak mungkin.',
            'Iya, mungkin.'
        ];

        const randomAnswer = answers[Math.floor(Math.random() * answers.length)];

        await sock.sendMessage(from, {
            text: `${randomAnswer}`
        }, { quoted: m });
    }
};
