import { downloadContentFromMessage } from '@whiskeysockets/baileys';

const WaveformFactory = {
    sine: (len = 64) => {
        const buf = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
            buf[i] = Math.floor(50 + 45 * Math.sin((i / len) * Math.PI * 4));
        }
        return buf;
    },
    heartbeat: (len = 64) => {
        const buf = Buffer.alloc(len).fill(8);
        const mid = Math.floor(len / 2);
        buf[mid - 3] = 25; buf[mid - 2] = 85; buf[mid - 1] = 15;
        buf[mid] = 100; buf[mid + 1] = 35; buf[mid + 2] = 75; buf[mid + 3] = 18;
        return buf;
    },
    pyramid: (len = 64) => {
        const buf = Buffer.alloc(len);
        const half = len / 2;
        for (let i = 0; i < len; i++) {
            const ratio = i < half ? (i / half) : ((len - i) / half);
            buf[i] = Math.floor(10 + ratio * 85);
        }
        return buf;
    },
    spike: (len = 64) => {
        const buf = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
            buf[i] = i % 2 === 0 ? 100 : 10;
        }
        return buf;
    },
    random: (len = 64) => {
        const buf = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
            buf[i] = Math.floor(20 + Math.random() * 80);
        }
        return buf;
    }
};
export default {
    name: 'vnwave',
    aliases: ['vncustom', 'pttwave', 'wave', 'waveform'],
    category: 'tools',
    desc: 'Kirim ulang Voice Note dengan kustomisasi visual waveform',
    async execute({ sock, from, m, args }) {
        const quoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const audioMsg = quoted?.audioMessage || m.message?.audioMessage;

        if (!audioMsg) {
            return sock.sendMessage(from, { 
                text: 'Reply audio/VN dengan opsi pola:\n*.vnwave <sine|heartbeat|pyramid|spike|random>*</sine|heartbeat|pyramid|spike|random>' 
            }, { quoted: m });
        }

        const style = (args[0] || 'sine').toLowerCase();
        const patternFunc = WaveformFactory[style] || WaveformFactory.sine;
        const customWaveform = patternFunc(64);

        const stream = await downloadContentFromMessage(audioMsg, 'audio');
        let buffer = Buffer.alloc(0);
        for await (const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk]);
        }

        await sock.sendMessage(from, {
            audio: buffer,
            mimetype: 'audio/mp4',
            ptt: true,
            waveform: customWaveform
        }, { quoted: m });
    }
};
