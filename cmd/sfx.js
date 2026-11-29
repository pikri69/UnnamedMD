import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import __mod1__ from 'child_process';
const { exec } = __mod1__;
import fs from 'fs';
import path from 'path';
export default {
    name: 'sfx',
    aliases: ['audioeffect', 'vfx', 'filteraudio'],

    async execute(ctx) {
        const { sock, m, from, args, downloadContentFromMessage } = ctx;

        const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const audioMessage = quoted?.audioMessage;

        if (!audioMessage) {
            return sock.sendMessage(from, {
                text: 'Balas audio/VN dengan perintah ini!\n\n*Daftar Efek:* earrape, xtraloud, squirrel, robot, bass, slow, fast, reverse, nightcore, pitch'
            }, { quoted: m });
        }

        const effect = args[0]?.toLowerCase();
        if (!effect) {
            return sock.sendMessage(from, {
                text: 'Pilih efeknya!\nContoh: `.sfx earrape`\n\n*Efek tersedia:* earrape, xtraloud, squirrel, robot, bass, slow, fast, reverse, nightcore, pitch'
            }, { quoted: m });
        }

        const filters = {
            earrape: 'volume=12,volume=10,asetrate=44100*1.1',
            xtraloud: 'volume=12',
            squirrel: 'asetrate=44100*1.5,aresample=44100',
            robot: 'asetrate=44100*0.8,aresample=44100,flanger',
            bass: 'equalizer=f=100:width_type=h:width=200:g=15',
            slow: 'atempo=0.7',
            fast: 'atempo=1.5',
            reverse: 'areverse',
            nightcore: 'asetrate=44100*1.25,aresample=44100',
            pitch: 'asetrate=44100*0.6,aresample=44100'
        };

        const filterArgs = filters[effect];
        if (!filterArgs) {
            return sock.sendMessage(from, { text: `Efek *${effect}* tidak ditemukan!` }, { quoted: m });
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        const tmpDir = path.join(__dirname, '../tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }

        const tmpIn = path.join(tmpDir, `in_${Date.now()}.ogg`);
        const tmpOut = path.join(tmpDir, `out_${Date.now()}.opus`);

        try {
            const stream = await downloadContentFromMessage(audioMessage, 'audio');
            let buffer = Buffer.alloc(0);
            for await (const chunk of stream) {
                buffer = Buffer.concat([buffer, chunk]);
            }

            fs.writeFileSync(tmpIn, buffer);

            const cmd = `ffmpeg -y -i "${tmpIn}" -af "${filterArgs}" -c:a opus -strict -2 "${tmpOut}"`;

            exec(cmd, async (err, stdout, stderr) => {
                if (err) {
                    console.error('FFmpeg Error Log:', stderr);
                    cleanupFiles([tmpIn, tmpOut]);
                    await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
                    return sock.sendMessage(from, { text: 'Gagal memproses audio!' }, { quoted: m });
                }

                const processedAudio = fs.readFileSync(tmpOut);

                await sock.sendMessage(from, {
                    audio: processedAudio,
                    mimetype: 'audio/ogg; codecs=opus',
                    ptt: true
                }, { quoted: m });

                await sock.sendMessage(from, { react: { text: '✅', key: m.key } });

                cleanupFiles([tmpIn, tmpOut]);
            });

        } catch (e) {
            cleanupFiles([tmpIn, tmpOut]);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: 'Terjadi kesalahan internal.' }, { quoted: m });
        }
    }
};

function cleanupFiles(files) {
    files.forEach(file => {
        if (fs.existsSync(file)) fs.unlinkSync(file);
    });
}
