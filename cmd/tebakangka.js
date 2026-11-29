global.tebakAngkaSession = global.tebakAngkaSession || {};
export default {
    name: 'tebakangka',
    aliases: ['ta'],
    async execute(ctx) {
        const { sock, m, from, args, prefix } = ctx;
        const input = args[0]?.toLowerCase();

        if (input === 'reset' || input === 'menyerah') {
            if (!global.tebakAngkaSession[from]) {
                return sock.sendMessage(from, { text: '⚠️ Tidak ada sesi Tebak Angka yang aktif.' }, { quoted: m });
            }
            clearTimeout(global.tebakAngkaSession[from].timer);
            delete global.tebakAngkaSession[from];
            return sock.sendMessage(from, { text: '🏳️ Sesi Tebak Angka berhasil direset.' }, { quoted: m });
        }

        if (!global.tebakAngkaSession[from]) {
            let maxRange = 100;

            if (args[0] && !isNaN(args[0]) && parseInt(args[0]) > 5) {
                maxRange = parseInt(args[0]);
            }

            const secretNum = Math.floor(Math.random() * maxRange) + 1;

            const timer = setTimeout(() => {
                if (global.tebakAngkaSession[from]) {
                    const target = global.tebakAngkaSession[from].target;
                    delete global.tebakAngkaSession[from];
                    sock.sendMessage(from, { text: `⏰ *WAKTU HABIS!* Game Tebak Angka dihentikan.\nAngka rahasianya adalah: *${target}*` });
                }
            }, 60000);

            global.tebakAngkaSession[from] = {
                target: secretNum,
                max: maxRange,
                kesempatan: 5,
                timer
            };

            if (!args[0] || (args[0] && parseInt(args[0]) > 5 && !args[1])) {
                return sock.sendMessage(from, {
                    text: `🎲 *TEBAK ANGKA (1 - ${maxRange})*\n\nBot telah memilih angka rahasia antara 1 sampai ${maxRange}!\nKamu punya *5 kesempatan* (Timeout: 1 Menit/langkah).\n\n👉 Ketik \`${prefix}ta <angka>\` untuk menebak.`
                }, { quoted: m });
            }
        }

        const session = global.tebakAngkaSession[from];
        const guess = parseInt(args[0]);

        if (isNaN(guess)) {
            return sock.sendMessage(from, { 
                text: `⚠️ Masukkan angka tebakanmu (1 - ${session.max})!\n\n• Tebak: \`${prefix}ta <angka>\`\n• Reset: \`${prefix}ta reset\`` 
            }, { quoted: m });
        }

        clearTimeout(session.timer);
        session.timer = setTimeout(() => {
            if (global.tebakAngkaSession[from]) {
                const target = global.tebakAngkaSession[from].target;
                delete global.tebakAngkaSession[from];
                sock.sendMessage(from, { text: `⏰ *WAKTU HABIS!* Game Tebak Angka dihentikan.\nAngka rahasianya adalah: *${target}*` });
            }
        }, 60000);

        if (guess === session.target) {
            clearTimeout(session.timer);
            delete global.tebakAngkaSession[from];
            return sock.sendMessage(from, { 
                text: `🎉 *TEPAT SEKALI!* Angka rahasianya adalah *${guess}*.\n\nSelamat, kamu menang!` 
            }, { quoted: m });
        }

        session.kesempatan -= 1;

        if (session.kesempatan <= 0) {
            const secret = session.target;
            clearTimeout(session.timer);
            delete global.tebakAngkaSession[from];
            return sock.sendMessage(from, { 
                text: `💥 *GAME OVER!* Kesempatanmu telah habis.\n\nAngka rahasia yang benar adalah: *${secret}*` 
            }, { quoted: m });
        }

        const hint = guess < session.target ? '📉 Terlalu *KECIL*' : '📈 Terlalu *BESAR*';
        await sock.sendMessage(from, {
            text: `❌ Tebakanmu ${hint}!\n\nSisa Kesempatan: *${session.kesempatan}*\n⏱️ Timer direset ke 1 menit.\n👉 Ketik \`${prefix}ta <angka>\` lagi.`
        }, { quoted: m });
    }
};
