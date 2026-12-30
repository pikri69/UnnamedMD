import axios from 'axios'
import * as cheerio from 'cheerio'

const BASE_URL = 'https://www.myinstants.com'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36'

const get = (url, responseType) =>
  axios.get(url, { responseType, headers: { 'user-agent': UA }, timeout: 30000 })

async function scrapeSounds(url) {
  const { data: html } = await get(url, 'text')
  const $ = cheerio.load(html)
  const items = []

  $('div.instant').each((_, el) => {
    const onclick = $(el).find('button.small-button').attr('onclick') || $(el).find('button').attr('onclick') || ''
    const match = onclick.match(/['"](\/media\/sounds\/[^'"]+)['"]/)
    if (!match) return
    const name = $(el).find('.instant-link').text().trim() || 'soundmeme'
    items.push({
      name,
      sound: `${BASE_URL}${match[1]}`
    })
  })

  return items
}

async function sendSoundAudio(conn, m, item) {
  if (!item?.sound) throw new Error('Link audiona euweuh.')
  const { data } = await get(item.sound, 'arraybuffer')

  await conn.sendMessage(m.chat, {
    audio: Buffer.from(data),
    mimetype: 'audio/mpeg',
    fileName: `${item.name || 'soundmeme'}.mp3`,
    ptt: false
  }, { quoted: m })
}

export default {
  name: 'soundmeme',
  aliases: [],
  category: 'sound',
  description: 'Cari / random sound meme',
  async execute({ sock, m, args }) {
    await m.react('🕒')

    try {
      const query = args.join(' ').trim()

      if (query) {
        const results = await scrapeSounds(`${BASE_URL}/en/search/?name=${encodeURIComponent(query)}`)

        if (!results.length) {
          await m.react('❌')
          return m.reply(`❌ Sound meme *"${query}"* teu kapanggih.`)
        }

        await sendSoundAudio(sock, m, results[0])
        await m.react('✅')
        return
      }

      const results = await scrapeSounds(`${BASE_URL}/en/index/id/`)

      if (!results.length) {
        await m.react('❌')
        return m.reply('❌ Gagal nyokot sound meme random.')
      }

      const picked = results[Math.floor(Math.random() * results.length)]
      await sendSoundAudio(sock, m, picked)
      await m.react('✅')
    } catch (e) {
      console.error('[soundmeme error]', e)
      await m.react('❌')
      await m.reply(`❌ ${e.message || e}`)
    }
  }
}
