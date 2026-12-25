import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { getContentType, normalizeMessageContent } from '@whiskeysockets/baileys';
import { attachAlbum, downloadAlbumMedia, isAlbumMessage } from '../lib/index.js';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 30;

function sanitizeFileName(name, fallback = 'document') {
    const cleaned = String(name || '')
        .trim()
        .replace(/\.pdf$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .slice(0, 80);
    return `${cleaned || fallback}.pdf`;
}

async function normalizeImageForPDF(buffer) {
    const img = sharp(buffer).rotate();
    const meta = await img.metadata();
    if (meta.hasAlpha) {
        return img.png().toBuffer();
    }
    return img.jpeg({ quality: 92 }).toBuffer();
}

function createPDF(images) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
                autoFirstPage: false,
                compress: true,
            });

            const chunks = [];
            doc.on('data', (chunk) => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            for (const image of images) {
                doc.addPage({
                    size: 'A4',
                    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
                });

                doc.image(image, MARGIN, MARGIN, {
                    fit: [A4_WIDTH - MARGIN * 2, A4_HEIGHT - MARGIN * 2],
                    align: 'center',
                    valign: 'center',
                });
            }

            doc.end();
        } catch (error) {
            reject(error);
        }
    });
}

async function buildAndSendPDF(sock, from, m, rawBuffers, fileName) {
    const normalized = [];
    for (const buf of rawBuffers) {
        try {
            normalized.push(await normalizeImageForPDF(buf));
        } catch {
            // Abaikan format media yang tidak didukung/rusak
        }
    }
    if (normalized.length === 0) return false;

    const pdfBuffer = await createPDF(normalized);
    await sock.sendMessage(
        from,
        {
            document: pdfBuffer,
            mimetype: 'application/pdf',
            fileName,
        },
        { quoted: m }
    );
    return true;
}

async function downloadSingleImage(m) {
    if (m.isImage && typeof m.download === 'function') {
        const buffer = await m.download();
        if (Buffer.isBuffer(buffer)) return buffer;
    }
    if (m.quoted?.isImage && typeof m.quoted.download === 'function') {
        const buffer = await m.quoted.download();
        if (Buffer.isBuffer(buffer)) return buffer;
    }
    return null;
}

export default {
    name: 'topdf',
    aliases: ['pdf'],

    async execute({ sock, m, from, args = [] }) {
        attachAlbum(sock);

        // 1. Reply ke albumMessage (atau salah satu item di album) -> otomatis gabung semua foto
        const album = sock.getAlbumFromReply(m);
        if (album) {
            const imageItems = album.media.filter((item) => {
                const type = getContentType(normalizeMessageContent(item?.message));
                return type === 'imageMessage';
            });

            if (imageItems.length === 0) return;

            try {
                const downloaded = await downloadAlbumMedia(imageItems, sock);
                const buffers = downloaded.map((d) => d.buffer).filter(Buffer.isBuffer);
                if (buffers.length === 0) return;

                const albumCaption = album.albumMessage?.caption?.trim();
                const fileName = sanitizeFileName(args.join(' ') || albumCaption, 'album');
                await buildAndSendPDF(sock, from, m, buffers, fileName);
            } catch (error) {
                console.error('[TOPDF ALBUM ERROR]', error);
                return m.reply(`❌ Gagal mengonversi album ke PDF:\n${error.message}`);
            }
            return;
        }

        // Fallback jika reply ke albumMessage yang masuk sebelum bot mencatat itemnya
        const quotedContent = normalizeMessageContent(m.quoted?.message);
        if (m.quoted && isAlbumMessage({ message: quotedContent })) {
            return m.reply('⚠️ Album terdeteksi, tetapi item fotonya belum tercatat di memori bot.');
        }

        // 2. Foto tunggal (kirim dengan caption atau reply ke foto)
        const imageBuffer = await downloadSingleImage(m);
        if (!imageBuffer) return;

        try {
            const fileName = sanitizeFileName(args.join(' '), 'image');
            await buildAndSendPDF(sock, from, m, [imageBuffer], fileName);
        } catch (error) {
            console.error('[TOPDF ERROR]', error);
            return m.reply(`❌ Gagal mengonversi gambar:\n${error.message}`);
        }
    },
};
