import axios from 'axios';
import sharp from 'sharp';

export default {
    name: 'help',
    aliases: ['menu'],
    async execute(ctx) {
        const { sock, from, m, sender, contactMap, READ_MORE } = ctx;

        const targetJid = m.sender || sender || m.rawSender;
        const savedContact =
            contactMap?.get(m.sender) ||
            contactMap?.get(m.rawSender) ||
            contactMap?.get(sender) ||
            {};

        const phoneFallback = m.senderNum || (targetJid ? '+' + targetJid.split('@')[0].replace(/[^0-9]/g, '') : '');
        const displayName = (
            m.pushName ||
            m.rawPushName ||
            savedContact.notify ||
            savedContact.name ||
            phoneFallback ||
            'pikri69'
        ).trim() || 'pikri69';

        let photoLine = '';
        try {
            const ppUrl = await sock.profilePictureUrl(targetJid, 'image');
            if (ppUrl) {
                const res = await fetch(ppUrl, { signal: AbortSignal.timeout(8000) });
                if (res.ok) {
                    const buf = Buffer.from(await res.arrayBuffer());
                    photoLine = `PHOTO;ENCODING=b;TYPE=JPEG:${buf.toString('base64')}\n`;
                }
            }
        } catch {}

        const imgRes = await axios.get('https://pikri69.vercel.app/img/pikri69.png', { responseType: 'arraybuffer' });
        const thumbSmall = await sharp(Buffer.from(imgRes.data))
            .resize(300, 300, { fit: 'cover' })
            .jpeg({ quality: 75 })
            .toBuffer();

        const menuText = `🤖 *MENU BOT*

📌 *Stiker & Media*
• \`.s\` / \`.sticker\` : Ubah media jadi stiker
• \`.asticker <reply audio>\` : Tambah audio ke dalam stiker
• \`.smeme <teks>|<teks>\` : Buat stiker meme dari gambar/stiker
• \`.tomedia\` : Ubah stiker jadi foto
• \`.toaudio\` : Ubah video/vn jadi audio
• \`.brat <teks>\` : Buat stiker gaya brat
• \`.bratvid <teks>\` : Buat stiker gaya brat versi GIF
• \`.sfx <efek>\` : Memberi efek suara ke VN/audio
• \`.waveform\` : Buat visualisasi gelombang audio

📥 *Downloader*
• \`.dl <url>\` : Unduh media dari berbagai tautan
• \`.play <judul>\` : Cari & putar audio dari YouTube
• \`.spotify <url/judul>\` : Unduh lagu dari Spotify
• \`.tt <url>\` : Unduh video/audio TikTok
• \`.yt <url>\` : Unduh video/audio YouTube

🛠️ *Tools*
• \`.ai <teks>\` : Bicara dengan AI Gemini
• \`.memora\` : Bicara dengan AI Memora
• \`.clck <url>\` : Pendekkan link URL
• \`.doc\` / \`.ocr\` : Ekstrak teks dari gambar/dokumen
• \`.topdf\` : Konversi gambar/teks menjadi PDF
• \`.rvo\` : Buka media View Once
• \`.getpp <nomor>\` : Ambil foto profil target
• \`.scraper\` : Alat bantu scraping web

🎮 *Game & Fun*
• \`.tebakangka\` / \`.ta\` : Game tebak angka
• \`.kerang\` : Tanya kerang ajaib
• \`.math\` : Game hitung matematika
• \`.dino\` : Game T-Rex Dino

${READ_MORE}⚙️ *Sistem & Owner*
• \`.info\` : Informasi pemilik & bot
• \`.ping\` : Cek latensi & respon bot
• \`.self\` / \`.public\` : Ubah mode akses bot
• \`.setprefix <prefix>\` : Ubah prefix perintah bot
• \`.help\` / \`.menu\` : Menampilkan daftar perintah`;

        await sock.relayMessage(from, {
            documentMessage: {
                url: 'https://mmg.whatsapp.net',
                mimetype: 'image/png',
                title: 'UnnamedMD Bot',
                fileName: 'UnnamedMD Bot',
                fileLength: '69000000000000',
                mediaKey: Buffer.alloc(32),
                fileSha256: Buffer.alloc(32),
                fileEncSha256: Buffer.alloc(32),
                jpegThumbnail: thumbSmall,
                caption: menuText,
                contextInfo: {
                    stanzaId: 'FAKE_STATUS_ID',
                    participant: '0@s.whatsapp.net',
                    remoteJid: 'status@broadcast',
                    quotedMessage: {
                        contactMessage: {
                            displayName,
                            vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;;;;\nFN:${displayName}\n${photoLine}END:VCARD`
                        }
                    }
                }
            }
        }, {});
    }
};
