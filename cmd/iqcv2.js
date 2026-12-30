/**
 * IQCV2 Fake Chat iPhone
 * creator : Hilman
 * Channel : https://whatsapp.com/channel/0029VbAYjQgKrWQulDTYcg2K
 * API     : https://brat.siputzx.my.id/
 */
import axios from 'axios'

// Pengganti lib/scrape/tempupload.js: host sementara, file publik selama 1 jam
async function tempUpload(buffer, filename, type) {
    const form = new FormData()
    form.append('reqtype', 'fileupload')
    form.append('time', '1h')
    form.append('fileToUpload', new Blob([buffer], { type }), filename)

    const res = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', { method: 'POST', body: form })
    const url = (await res.text()).trim()
    if (!res.ok || !url.startsWith('https://')) throw new Error(`Upload gagal (${res.status})`)
    return url
}

export default {
    name: 'iqcv2',
    aliases: [],
    category: 'tools',
    description: 'Fake quoted chat iPhone (API)',
    async execute({ sock, m, body, prefix, command }) {
        const text = body.slice(prefix.length).trim().replace(/^\S+\s*/, '')
        const ownMime = m.isImage ? (m.msg.imageMessage.mimetype || 'image/jpeg') : ''
        const source = ownMime ? m : m.quoted
        const mime = ownMime || m.quoted?.mime || ''
        const hasImage = /image/.test(mime)

        if (!text && !hasImage) {
            return m.reply(`✨ Kirim gambar atau reply + caption\n\nContoh:\n${prefix}${command} halo cihuyy`)
        }

        await m.reply('✨ waitt')

        try {
            let imageUrl
            if (hasImage) {
                const media = await source.download()
                if (!media) throw new Error('Gagal mengunduh gambar')
                imageUrl = await tempUpload(media, 'image.jpg', mime)
            }

            const time = new Date()
                .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' })
                .replace(':', '.')

            const res = await axios.post('https://brat.siputzx.my.id/v2/iphone-quoted', {
                sender: 'other',
                message: text || ' ',
                imageUrl,
                timestamp: time,
                time,
                status: { carrierName: 'INDOSAT', batteryPercentage: 88, signalStrength: 4, wifi: true },
                backgroundUrl: '',
                readStatus: true,
                emojiStyle: 'apple'
            }, { responseType: 'arraybuffer', timeout: 60000 })

            await sock.sendMessage(m.chat, { image: Buffer.from(res.data) }, { quoted: m })
        } catch (e) {
            console.error('[iqcv2]', e)
            await m.reply('❌ Gagal proses!')
        }
    }
}
