export default {
    name: 'doc',
    aliases: ['readtext', 'totext', 'ocr'],
    async execute(ctx) {
        const { sock, m, from, unwrapMessage, downloadContentFromMessage, axios } = ctx;
        const targetMsg = unwrapMessage(m.message?.extendedTextMessage?.contextInfo?.quotedMessage) || unwrapMessage(m.message);

        const imageMsg = targetMsg?.imageMessage;

        if (!imageMsg) return sock.sendMessage(from, { text: '⚠️ Kirim atau reply gambar dengan caption `.ocr` untuk membaca teks.' }, { quoted: m });

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const stream = await downloadContentFromMessage(imageMsg, 'image');
            let buffer = Buffer.alloc(0);
            for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

            const base64 = buffer.toString('base64');
            const formData = new URLSearchParams();
            formData.append('base64Image', `data:image/png;base64,${base64}`);
            formData.append('apikey', 'helloworld');

            const res = await axios.post('https://api.ocr.space/parse/image', formData, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });

            const parsedResults = res.data?.ParsedResults;
            if (!parsedResults || parsedResults.length === 0) {
                await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
                return sock.sendMessage(from, { text: '❌ Tidak dapat membaca teks dari gambar.' }, { quoted: m });
            }

            const extractedText = parsedResults[0].ParsedText.trim();
            if (!extractedText) {
                await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
                return sock.sendMessage(from, { text: '❌ Teks tidak ditemukan pada gambar.' }, { quoted: m });
            }

            await sock.sendMessage(from, { text: `📝 *HASIL OCR*\n\n${extractedText}` }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (e) {
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: '❌ Gagal memproses gambar untuk OCR.' }, { quoted: m });
        }
    }
};
