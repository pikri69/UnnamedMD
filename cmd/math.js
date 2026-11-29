global.mathSession = global.mathSession || {};
export default {
    name: 'math',
    aliases: ['kuismath', 'matematika'],
    async execute(ctx) {
        const { sock, m, from, args, prefix } = ctx;
        const input = args[0]?.toLowerCase();

        if (input === 'reset') {
            if (!global.mathSession[from]) return sock.sendMessage(from, { text: '⚠️ Tidak ada kuis matematika yang aktif.' }, { quoted: m });
            clearTimeout(global.mathSession[from].timer);
            delete global.mathSession[from];
            return sock.sendMessage(from, { text: '🏳️ Kuis matematika direset.' }, { quoted: m });
        }

        if (!global.mathSession[from]) {
            const operators = ['+', '-', '*'];
            const op = operators[Math.floor(Math.random() * operators.length)];
            let num1 = Math.floor(Math.random() * 30) + 1;
            let num2 = Math.floor(Math.random() * 20) + 1;

            if (op === '-' && num1 < num2) [num1, num2] = [num2, num1];

            let result = 0;
            if (op === '+') result = num1 + num2;
            if (op === '-') result = num1 - num2;
            if (op === '*') result = num1 * num2;

            const timer = setTimeout(() => {
                if (global.mathSession[from]) {
                    const ans = global.mathSession[from].answer;
                    const soal = global.mathSession[from].soal;
                    delete global.mathSession[from];
                    sock.sendMessage(from, { text: `⏰ *WAKTU HABIS!*\nSoal: *${soal}*\nJawaban yang benar adalah: *${ans}*` });
                }
            }, 60000);

            global.mathSession[from] = { answer: result, soal: `${num1} ${op} ${num2}`, timer };

            return sock.sendMessage(from, {
                text: `🧮 *KUIS MATEMATIKA*\n\nBerapakah hasil dari:\n❓ *${num1} ${op} ${num2} = ?*\n\n⏱️ Waktu menjawab: 1 Menit\n👉 Jawab dengan: \`${prefix}math <hasil>\``
            }, { quoted: m });
        }

        const session = global.mathSession[from];

        if (!input) {
            return sock.sendMessage(from, { 
                text: `⚠️ *Kuis Masih Berlangsung!*\n\n❓ Soal: *${session.soal} = ?*\n👉 Jawab dengan: \`${prefix}math <jawaban>\`` 
            }, { quoted: m });
        }

        const userAns = parseInt(input);

        if (isNaN(userAns)) {
            return sock.sendMessage(from, { 
                text: `⚠️ Masukkan angka jawabanmu!\nContoh: \`${prefix}math 25\`` 
            }, { quoted: m });
        }

        if (userAns === session.answer) {
            clearTimeout(session.timer);
            delete global.mathSession[from];
            return sock.sendMessage(from, { text: `🎉 *HEBAT!* Jawaban kamu tepat: *${userAns}*` }, { quoted: m });
        } else {
            return sock.sendMessage(from, { text: '❌ Jawaban kamu salah, hitung lagi baik-baik!' }, { quoted: m });
        }
    }
};
