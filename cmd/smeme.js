import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import __mod1__ from '@napi-rs/canvas';
import { sticker } from '../lib/sticker.js';

const { createCanvas, loadImage } = __mod1__;

function renderMemeOverlay(width, height, atas, bawah) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const drawText = (text, isTop = true) => {
        if (!text) return;
        const words = text.toUpperCase();

        let fontSize = Math.floor(width / 6.5);
        const maxWidth = width * 0.9;
        const maxHeight = height * 0.3;

        ctx.font = `bold ${fontSize}px Roboto, sans-serif`;
        let textMetrics = ctx.measureText(words);

        while ((textMetrics.width > maxWidth || fontSize > maxHeight) && fontSize > 20) {
            fontSize -= 2;
            ctx.font = `bold ${fontSize}px Roboto, sans-serif`;
            textMetrics = ctx.measureText(words);
        }

        ctx.textAlign = 'center';
        ctx.textBaseline = isTop ? 'top' : 'bottom';
        ctx.fillStyle = 'white';
        ctx.strokeStyle = 'black';
        ctx.lineWidth = Math.max(3, Math.floor(fontSize / 10));

        const marginY = Math.floor(height * 0.05);
        const y = isTop ? marginY : height - marginY;

        ctx.strokeText(words, width / 2, y);
        ctx.fillText(words, width / 2, y);
    };

    drawText(atas, true);
    drawText(bawah, false);

    return canvas.toBuffer('image/png');
}

async function overlayMemeOnVideo(videoBuffer, atas, bawah) {
    const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inVideo = path.join(os.tmpdir(), `smeme_in_${id}.mp4`);
    const overlayPng = path.join(os.tmpdir(), `smeme_ov_${id}.png`);
    const outGif = path.join(os.tmpdir(), `smeme_out_${id}.gif`);

    await fs.writeFile(inVideo, videoBuffer);
    const overlayBuf = renderMemeOverlay(512, 512, atas, bawah);
    await fs.writeFile(overlayPng, overlayBuf);

    try {
        await new Promise((resolve, reject) => {
            const ff = spawn('ffmpeg', [
                '-y',
                '-t', '8',
                '-i', inVideo,
                '-i', overlayPng,
                '-filter_complex',
                '[0:v]fps=12,scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1[bg];[bg][1:v]overlay=0:0,split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse',
                '-an',
                outGif
            ]);

            let errLog = '';
            ff.stderr.on('data', (d) => (errLog += d.toString()));
            ff.on('error', reject);
            ff.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(errLog.slice(-300) || `FFmpeg exit ${code}`));
            });
        });

        const gifBuf = await fs.readFile(outGif);
        return await sharp(gifBuf, { animated: true })
            .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .webp({ quality: 65, effort: 4 })
            .toBuffer();
    } finally {
        await fs.rm(inVideo, { force: true }).catch(() => {});
        await fs.rm(overlayPng, { force: true }).catch(() => {});
        await fs.rm(outGif, { force: true }).catch(() => {});
    }
}

export default {
    name: 'smeme',
    aliases: ['stickermeme', 'stikermeme', 'sm'],
    description: 'Membuat stiker meme dari gambar/video/GIF. Format: .smeme teks atas | teks bawah',
    execute: async ({ sock, m, args, from, unwrapMessage }) => {
        const ctxInfo = m.message?.extendedTextMessage?.contextInfo ||
                        m.message?.imageMessage?.contextInfo ||
                        m.message?.videoMessage?.contextInfo ||
                        m.message?.documentMessage?.contextInfo;

        const targetMsg = ctxInfo?.quotedMessage
            ? unwrapMessage(ctxInfo.quotedMessage)
            : unwrapMessage(m.message);

        const imageContent = targetMsg?.imageMessage;
        const videoContent = targetMsg?.videoMessage;
        const docContent = targetMsg?.documentMessage;

        const mediaContent = imageContent || videoContent || docContent;
        const dlType = imageContent ? 'image' : videoContent ? 'video' : docContent ? 'document' : null;

        if (!mediaContent) {
            return sock.sendMessage(from, { text: '❌ *Reply/Kirim gambar, GIF, atau video* dengan caption *.smeme teks atas | teks bawah*' }, { quoted: m });
        }

        if (!args.length) {
            return sock.sendMessage(from, { text: '❌ Masukkan teks meme!\n*Contoh:* .smeme teks atas | teks bawah' }, { quoted: m });
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            const stream = await downloadContentFromMessage(mediaContent, dlType);
            let bufferMedia = Buffer.alloc(0);
            for await (const chunk of stream) {
                bufferMedia = Buffer.concat([bufferMedia, chunk]);
            }

            const inputUser = args.join(' ');
            const [atas, bawah] = inputUser.split('|').map(t => t?.trim() || '');

            const isVideoOrGif = dlType === 'video' ||
                (dlType === 'document' && /video|gif/i.test(mediaContent?.mimetype || ''));

            let rawWebpOrPng;

            if (isVideoOrGif) {
                rawWebpOrPng = await overlayMemeOnVideo(bufferMedia, atas, bawah);
            } else {
                const metadata = await sharp(bufferMedia).metadata();
                const width = metadata.width;
                const height = metadata.height;

                const mime = metadata.format === 'png' ? 'image/png' : 'image/jpeg';
                const img = await loadImage(`data:${mime};base64,${bufferMedia.toString('base64')}`);

                const canvas = createCanvas(width, height);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                const overlayBuf = renderMemeOverlay(width, height, atas, bawah);
                const overlayImg = await loadImage(overlayBuf);
                ctx.drawImage(overlayImg, 0, 0, width, height);

                rawWebpOrPng = canvas.toBuffer('image/png');
            }

            const stickerBuffer = await sticker(rawWebpOrPng);

            await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: m });
            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });

        } catch (e) {
            console.error('[SMEME ERROR]:', e.message);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ Gagal membuat sticker meme: ${e.message}` }, { quoted: m });
        }
    }
};
