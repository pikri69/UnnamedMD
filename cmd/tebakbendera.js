const activeGames = new Map();

export default {
  name: 'tb',
  alias: ['bendera', 'tebakbendera'],
  async execute({ sock, m, from, args, axios }) {
    const existing = activeGames.get(from);
    if (existing && args.length > 0) {
      const guess = args.join(' ').toLowerCase().trim();
      if (existing.answers.includes(guess)) {
        clearTimeout(existing.timer);
        activeGames.delete(from);
        return m.reply(`Benar! Jawabannya: *${existing.display}*`);
      }
      return m.reply('Salah, coba lagi!');
    }

    if (existing) {
      clearTimeout(existing.timer);
      activeGames.delete(from);
    }

    const { data } = await axios.get('https://pikri69.vercel.app/api/tebakbendera');
    if (!data?.status || !data?.result) {
      return m.reply('Gagal mengambil soal bendera.');
    }

    const answers = Object.values(data.result.name)
      .filter(Boolean)
      .map((v) => String(v).toLowerCase().trim());

    const timer = setTimeout(() => {
      if (activeGames.has(from)) {
        activeGames.delete(from);
        sock.sendMessage(from, {
          text: `Waktu habis! Jawabannya: *${data.result.name.id}* (${data.result.name.en})`
        });
      }
    }, 30000);

    activeGames.set(from, {
      answers,
      display: `${data.result.name.id} (${data.result.name.en})`,
      timer
    });

    try {
      await sock.sendMessage(
        from,
        {
          image: { url: data.result.img },
          caption: 'Bendera negara manakah ini? Balas dengan *.tb <jawaban>* dalam 30 detik!'
        },
        { quoted: m }
      );
    } catch (err) {
      clearTimeout(timer);
      activeGames.delete(from);
      throw err;
    }
  }
};
