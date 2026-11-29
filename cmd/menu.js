export default {
    name: 'help',
    aliases: ['menu'],
    async execute(ctx) {

        const { sock, from, m, READ_MORE } = ctx;

        const menuText = `🤖 *MENU BOT*

📌 *Stiker & Media*
• \`.s\` / \`.sticker\` : Ubah media jadi stiker
• \`.asticker <reply audio>\` : Tambah audio ke dalam stiker
• \`.smeme <teks>|<teks>\` : Buat stiker meme dari gambar/stiker
• \`.toimg\` : Ubah stiker jadi foto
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
• \`.temagc\` : Ganti tema obrolan grup
• \`.help\` / \`.menu\` : Menampilkan daftar perintah`;

        await sock.sendMessage(from, { text: menuText }, { quoted: m });
    }
};
