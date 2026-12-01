const activeGames = new Map();

export default {
  name: 'tebakbendera',
  alias: ['bendera', 'tb'],
  async execute({ sock, m, from, sender, axios }) {
    const { data } = await axios.get('https://pikri69.vercel.app/api/tebakbendera');
    if (!data?.status || !data?.result) {
      return m.reply('Gagal mengambil soal bendera.');
    }

    const answers = Object.values(data.result.name)
      .filter(Boolean)
      .map((v) => String(v).toLowerCase().trim());

    activeGames.set(from, {
      answers,
      display: `${data.result.name.id} (${data.result.name.en})`,
      timer: setTimeout(() => {
        if (activeGames.has(from)) {
          activeGames.delete(from);
          sock.sendMessage(from, {
            text: `Waktu habis! Jawabannya: *${data.result.name.id}* (${data.result.name.en})`
          });
        }
      }, 30000)
    });

    await sock.sendMessage(
      from,
      {
        image: { url: data.result.img },
        caption: 'Bendera negara manakah ini? Balas pesan ini dalam 30 detik!\n*(ID / EN / JP / ZH)*'
      },
      { quoted: m }
    );
  }
};
