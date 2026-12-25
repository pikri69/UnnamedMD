import { proto, getAudioDuration } from '@whiskeysockets/baileys';
import {
    randomBytes,
    createCipheriv,
    createHmac,
    createHash,
    hkdfSync
} from 'node:crypto';
import { writeFile, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sticker } from '../lib/sticker.js';

const MAX_AUDIO_DURATION = 0; // 0 / null / Infinity = tanpa batas durasi (isi angka detik > 0 jika ingin membatasi)

function varint(n) {
    const o = [];
    while (n > 127) {
        o.push((n % 128) | 128);
        n = Math.floor(n / 128);
    }
    o.push(n);
    return Buffer.from(o);
}

function ld(f, body) {
    return Buffer.concat([varint(f * 8 + 2), varint(body.length), body]);
}

function toOpus(input, maxDuration = MAX_AUDIO_DURATION) {
    return new Promise((resolve, reject) => {
        const durationLimit = Number(maxDuration);
        const p = spawn('ffmpeg', [
            '-v', 'error',
            '-i', 'pipe:0',
            ...(Number.isFinite(durationLimit) && durationLimit > 0 ? ['-t', String(durationLimit)] : []),
            '-vn',
            '-map_metadata', '-1',
            '-c:a', 'opus',
            '-strict', '-2',
            '-b:a', '64k',
            '-ar', '48000',
            '-ac', '1',
            '-f', 'ogg',
            'pipe:1'
        ]);

        const out = [];
        let err = '';

        p.stdout.on('data', d => out.push(d));
        p.stderr.on('data', d => err += d);
        p.on('error', reject);
        p.on('close', code => {
            if (code !== 0) return reject(new Error(err.slice(-300) || `FFmpeg audio konversi gagal (code ${code})`));
            resolve({
                buf: Buffer.concat(out),
                mimetype: 'audio/ogg; codecs=opus'
            });
        });

        p.stdin.on('error', () => {});
        p.stdin.end(input);
    });
}

function parseWebp(b) {
    try {
        if (
            b.length < 30 ||
            b.toString('ascii', 0, 4) !== 'RIFF' ||
            b.toString('ascii', 8, 12) !== 'WEBP'
        ) return { width: 512, height: 512, isAnimated: false };

        const c = b.toString('ascii', 12, 16);
        if (c === 'VP8 ') {
            return {
                width: b.readUInt16LE(26) & 0x3fff,
                height: b.readUInt16LE(28) & 0x3fff,
                isAnimated: false
            };
        }
        if (c === 'VP8L') {
            return {
                width: 1 + (b[21] | ((b[22] & 0x3f) << 8)),
                height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)),
                isAnimated: false
            };
        }
        if (c === 'VP8X') {
            return {
                width: 1 + b.readUIntLE(24, 3),
                height: 1 + b.readUIntLE(27, 3),
                isAnimated: (b[20] & 2) !== 0 || b.includes(Buffer.from('ANIM'))
            };
        }
    } catch {}
    return { width: 512, height: 512, isAnimated: false };
}

const HKDF_INFO = {
    audio: 'WhatsApp Audio Keys',
    sticker: 'WhatsApp Image Keys'
};

async function uploadMedia(sock, plain, kind) {
    const mediaKey = randomBytes(32);
    const k = Buffer.from(
        hkdfSync('sha256', mediaKey, Buffer.alloc(32), HKDF_INFO[kind], 112)
    );

    const iv = k.subarray(0, 16);
    const cipher = createCipheriv('aes-256-cbc', k.subarray(16, 48), iv);
    const enc = Buffer.concat([
        cipher.update(plain),
        cipher.final()
    ]);

    const mac = createHmac('sha256', k.subarray(48, 80))
        .update(iv)
        .update(enc)
        .digest()
        .subarray(0, 10);

    const file = Buffer.concat([enc, mac]);
    const fileEncSha256 = createHash('sha256').update(file).digest();
    const tmp = join(tmpdir(), `as-${kind}-${randomBytes(8).toString('hex')}.enc`);

    await writeFile(tmp, file);

    try {
        const res = await sock.waUploadToServer(tmp, {
            fileEncSha256B64: fileEncSha256.toString('base64'),
            mediaType: kind
        });

        if (!res?.directPath) {
            throw new Error(`Upload ${kind} gagal (directPath tidak ditemukan).`);
        }

        return {
            url: res.mediaUrl || `https://mmg.whatsapp.net${res.directPath}`,
            directPath: res.directPath,
            mediaKey,
            fileEncSha256,
            fileSha256: createHash('sha256').update(plain).digest(),
            fileLength: plain.length,
            mediaKeyTimestamp: Math.floor(Date.now() / 1000)
        };
    } finally {
        unlink(tmp).catch(() => {});
    }
}

function generateDefaultStickerImage(sharp) {
    const svg = `
    <svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#00a884;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#128c7e;stop-opacity:1" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="64" fill="url(#grad)"/>
      <circle cx="256" cy="220" r="110" fill="#ffffff" opacity="0.2"/>
      <text x="50%" y="245" font-size="120" text-anchor="middle" dominant-baseline="middle" fill="#FFFFFF">🔊</text>
      <text x="50%" y="380" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="34" text-anchor="middle" fill="#FFFFFF">AUDIO STICKER</text>
      <text x="50%" y="420" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" text-anchor="middle" fill="#d1fae5">Tap to Play</text>
    </svg>
    `;
    return sharp(Buffer.from(svg)).png().toBuffer();
}

const isAudioMsg = (msgObj) => {
    if (!msgObj) return false;
    const mime = msgObj.mime || msgObj.msg?.mimetype || msgObj.msg?.audioMessage?.mimetype || '';
    return Boolean(msgObj.isAudio || msgObj.type === 'audioMessage' || mime.startsWith('audio/'));
};

const isGifMsg = (msgObj) => {
    if (!msgObj) return false;
    const mime = msgObj.mime || msgObj.msg?.mimetype || msgObj.msg?.videoMessage?.mimetype || '';
    return Boolean(
        msgObj.isGif ||
        msgObj.msg?.gifPlayback ||
        msgObj.msg?.videoMessage?.gifPlayback ||
        mime.includes('gif')
    );
};

const isVideoMsg = (msgObj) => {
    if (!msgObj || isGifMsg(msgObj)) return false;
    const mime = msgObj.mime || msgObj.msg?.mimetype || msgObj.msg?.videoMessage?.mimetype || '';
    return Boolean(msgObj.isVideo || msgObj.type === 'videoMessage' || mime.startsWith('video/'));
};

const isVisualTarget = (msgObj) => {
    if (!msgObj) return false;
    const mime = msgObj.mime || msgObj.msg?.mimetype || '';
    return Boolean(
        msgObj.isImage ||
        msgObj.isVideo ||
        msgObj.isGif ||
        msgObj.isSticker ||
        mime.startsWith('image/') ||
        mime.startsWith('video/')
    );
};

export default {
    name: 'audiosticker',
    aliases: ['asticker', 'stickeraudio', 'saudio', 'stikersuara'],
    description: 'Membuat WhatsApp Audio Sticker (support audio/VN, video, gambar, GIF, & stiker)',

    async execute(ctx) {
        const { sock, m, from, args, sharp, axios } = ctx;

        const q = m.quoted;
        let audioBuf = null;
        let videoSourceBuf = null;

        if (isAudioMsg(q)) {
            audioBuf = await q.download().catch(() => null);
        } else if (isAudioMsg(m)) {
            audioBuf = await m.download().catch(() => null);
        } else if (isVideoMsg(m)) {
            videoSourceBuf = await m.download().catch(() => null);
            audioBuf = videoSourceBuf;
        } else if (isVideoMsg(q)) {
            videoSourceBuf = await q.download().catch(() => null);
            audioBuf = videoSourceBuf;
        }

        if (!audioBuf) {
            return sock.sendMessage(from, {
                text: '❌ *Balas (reply) pesan audio/VN/video* atau kirim video/audio dengan caption `.audiosticker`!\n\n' +
                      '📌 *Format Penggunaan:*\n' +
                      '• Kirim video dengan caption: `.audiosticker` *(Otomatis pakai video & audionya)*\n' +
                      '• Reply video dengan: `.audiosticker` *(Otomatis pakai video & audionya)*\n' +
                      '• Reply audio dengan: `.audiosticker`\n' +
                      '• Kirim gambar/video/GIF dengan caption `.audiosticker` sambil reply audio\n' +
                      '• Reply stiker/video/gambar/GIF lalu kirim audio dengan caption `.audiosticker`\n' +
                      '• Reply audio/video + link media: `.audiosticker https://...`'
            }, { quoted: m });
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const isCrop = args.includes('-c') || args.includes('--crop');
            const filteredArgs = args.filter(a => a !== '-c' && a !== '--crop');
            let visualBuf = null;

            if (isVisualTarget(m)) {
                visualBuf = videoSourceBuf && isVideoMsg(m)
                    ? videoSourceBuf
                    : await m.download().catch(() => null);
            }

            if (!visualBuf && isVisualTarget(q)) {
                visualBuf = videoSourceBuf && isVideoMsg(q)
                    ? videoSourceBuf
                    : await q.download().catch(() => null);
            }

            if (!visualBuf && filteredArgs[0] && /^https?:\/\//i.test(filteredArgs[0])) {
                try {
                    const res = await axios.get(filteredArgs[0], { responseType: 'arraybuffer', timeout: 15000 });
                    visualBuf = Buffer.from(res.data);
                } catch (e) {
                    console.warn('[AUDIOSTICKER] Gagal mengambil media dari URL:', e.message);
                }
            }

            if (!visualBuf) {
                try {
                    const ppUrl = await sock.profilePictureUrl(m.sender, 'image').catch(() => null);
                    if (ppUrl) {
                        const res = await axios.get(ppUrl, { responseType: 'arraybuffer', timeout: 7000 });
                        visualBuf = Buffer.from(res.data);
                    }
                } catch {}
            }

            if (!visualBuf) {
                visualBuf = await generateDefaultStickerImage(sharp);
            }

            const opus = await toOpus(audioBuf, MAX_AUDIO_DURATION);

            let durationSeconds = 1;
            try {
                const dur = await getAudioDuration(opus.buf);
                if (dur && !isNaN(dur)) {
                    durationSeconds = Math.max(1, Math.round(dur));
                }
            } catch {
                durationSeconds = Math.max(1, Math.round(opus.buf.length / 8000));
            }

            const waveform = new Uint8Array(64);
            for (let i = 0; i < 64; i++) {
                waveform[i] = Math.floor(Math.sin((i / 64) * Math.PI) * 75 + 15);
            }

            const stickerBuf = await sticker(visualBuf, {
                type: isCrop ? 'crop' : 'full',
                maxDuration: MAX_AUDIO_DURATION,
                fps: 10,
                quality: 60,
                forceFfmpeg: true
            });

            const pngThumb = await sharp(stickerBuf, { page: 0 })
                .resize(32, 32)
                .png()
                .toBuffer()
                .catch(() => null);

            const webpMeta = parseWebp(stickerBuf);

            const [a, s] = await Promise.all([
                uploadMedia(sock, opus.buf, 'audio'),
                uploadMedia(sock, stickerBuf, 'sticker')
            ]);

            const mediaDomainInfo = key =>
                ld(74, Buffer.concat([
                    Buffer.from([0x08, 0x01]),
                    ld(2, key)
                ]));

            const audioBytes = Buffer.concat([
                Buffer.from(proto.Message.AudioMessage.encode(
                    proto.Message.AudioMessage.create({
                        url: a.url,
                        mimetype: opus.mimetype,
                        fileSha256: a.fileSha256,
                        fileEncSha256: a.fileEncSha256,
                        fileLength: a.fileLength,
                        seconds: durationSeconds,
                        ptt: false,
                        waveform: waveform,
                        mediaKey: a.mediaKey,
                        directPath: a.directPath,
                        mediaKeyTimestamp: a.mediaKeyTimestamp
                    })
                ).finish()),
                ld(17, mediaDomainInfo(a.mediaKey))
            ]);

            const stickerBase = Buffer.concat([
                Buffer.from(proto.Message.StickerMessage.encode(
                    proto.Message.StickerMessage.create({
                        url: s.url,
                        fileSha256: s.fileSha256,
                        fileEncSha256: s.fileEncSha256,
                        mediaKey: s.mediaKey,
                        mimetype: 'image/webp',
                        height: webpMeta.height,
                        width: webpMeta.width,
                        directPath: s.directPath,
                        fileLength: s.fileLength,
                        mediaKeyTimestamp: s.mediaKeyTimestamp,
                        isAnimated: webpMeta.isAnimated,
                        pngThumbnail: pngThumb || undefined,
                        stickerSentTs: Date.now()
                    })
                ).finish()),
                ld(17, Buffer.concat([
                    mediaDomainInfo(s.mediaKey),
                    ld(82, varint(13001))
                ]))
            ]);

            const futureProofBody = ld(
                1,
                ld(26, Buffer.concat([
                    stickerBase,
                    ld(26, audioBytes)
                ]))
            );

            const RAW = Symbol('rawFields');
            const payload = proto.Message.create({
                messageContextInfo: {
                    messageSecret: randomBytes(32)
                }
            });

            payload[RAW] = [[134, futureProofBody]];

            const originalEncode = proto.Message.encode;
            proto.Message.encode = function (msg, w) {
                const out = originalEncode.call(this, msg, w);
                if (msg && msg[RAW]) {
                    for (const [f, body] of msg[RAW]) {
                        out.uint32(f * 8 + 2).bytes(body);
                    }
                }
                return out;
            };

            try {
                await sock.relayMessage(from, payload, {});
            } finally {
                proto.Message.encode = originalEncode;
            }

            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });

        } catch (err) {
            console.error('[AUDIOSTICKER ERROR]', err);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, {
                text: `❌ *Gagal membuat audio sticker:*\n\`\`\`${err.message}\`\`\``
            }, { quoted: m });
        }
    }
};
