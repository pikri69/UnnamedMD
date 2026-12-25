import fsP from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCanvas } from '@napi-rs/canvas';
import { getContentType, normalizeMessageContent } from '@whiskeysockets/baileys';
import { sendAlbumMessage } from '../lib/index.js';

const execFileAsync = promisify(execFile);

async function whichBin(name) {
    try {
        const { stdout } = await execFileAsync('which', [name]);
        return stdout.trim() || null;
    } catch {
        return null;
    }
}

async function downloadStream(downloadContentFromMessage, mediaObj, mediaType) {
    const stream = await downloadContentFromMessage(mediaObj, mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
}

async function animatedWebpToMp4(buffer, sharp) {
    const tmpDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'tomedia-webp-'));
    try {
        const meta = await sharp(buffer, { animated: true }).metadata();
        const pages = Math.min(meta.pages || 1, 90);
        const delays = Array.isArray(meta.delay) && meta.delay.length ? meta.delay : [100];
        const avgDelayMs = Math.max(20, delays.reduce((a, b) => a + (b || 100), 0) / delays.length);
        const fps = Math.min(24, Math.max(1, Math.round(1000 / avgDelayMs)));
        const outFps = Math.max(fps, 15);
        const durationSec = pages / fps;
        const loops = durationSec < 1.5 ? Math.max(1, Math.ceil(1.5 / durationSec) - 1) : 0;

        const concurrency = 4;
        for (let start = 0; start < pages; start += concurrency) {
            const batch = [];
            for (let i = start; i < Math.min(start + concurrency, pages); i++) {
                const framePath = path.join(tmpDir, `frame_${String(i).padStart(4, '0')}.png`);
                batch.push(
                    sharp(buffer, { page: i })
                        .png()
                        .toBuffer()
                        .then((frameBuf) => fsP.writeFile(framePath, frameBuf))
                );
            }
            await Promise.all(batch);
        }

        const outPath = path.join(tmpDir, 'out.mp4');
        const inputArgs = [
            '-y',
            ...(loops > 0 ? ['-stream_loop', String(loops)] : []),
            '-framerate', String(fps),
            '-i', path.join(tmpDir, 'frame_%04d.png'),
            '-vf', "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
            '-r', String(outFps),
            '-pix_fmt', 'yuv420p',
        ];

        let encoded = false;
        try {
            await execFileAsync('ffmpeg', [
                ...inputArgs,
                '-c:v', 'libx264',
                '-preset', 'fast',
                '-crf', '23',
                '-profile:v', 'baseline',
                '-level', '3.1',
                '-movflags', '+faststart',
                outPath,
            ], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 });
            encoded = true;
        } catch {
            const x264Bin = await whichBin('x264');
            if (!x264Bin) {
                throw new Error('FFmpeg tidak mendukung H.264 (`libx264`). Jalankan `pkg install x264 -y` di Termux.');
            }

            const y4mPath = path.join(tmpDir, 'frames.y4m');
            const h264Path = path.join(tmpDir, 'out.h264');

            await execFileAsync('ffmpeg', [
                ...inputArgs,
                '-f', 'yuv4mpegpipe',
                y4mPath,
            ], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 });

            await execFileAsync(x264Bin, [
                '--profile', 'baseline',
                '--level', '3.1',
                '--preset', 'fast',
                '--crf', '23',
                '--fps', String(outFps),
                '-o', h264Path,
                y4mPath,
            ], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 });

            await execFileAsync('ffmpeg', [
                '-y',
                '-f', 'h264',
                '-r', String(outFps),
                '-i', h264Path,
                '-c:v', 'copy',
                '-movflags', '+faststart',
                outPath,
            ], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 });

            encoded = true;
        }

        if (!encoded) {
            throw new Error('Gagal mengonversi stiker ke MP4.');
        }

        const mp4Buffer = await fsP.readFile(outPath);
        if (!mp4Buffer || mp4Buffer.length < 128) {
            throw new Error('Hasil encode video kosong atau rusak.');
        }

        return mp4Buffer;
    } finally {
        await fsP.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
}

function renderTextPagesToPng(text, title = '') {
    const width = 1080;
    const height = 1527;
    const margin = 64;
    const lineHeight = 32;
    const maxWidth = width - margin * 2;
    const maxLinesPerPage = Math.floor((height - margin * 2 - (title ? 52 : 0)) / lineHeight);

    const probe = createCanvas(width, 100).getContext('2d');
    probe.font = '22px sans-serif';

    const wrappedLines = [];
    for (const rawLine of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
        if (!rawLine) {
            wrappedLines.push('');
            continue;
        }
        let current = '';
        for (const word of rawLine.split(/(\s+)/)) {
            const test = current + word;
            if (probe.measureText(test).width > maxWidth && current) {
                wrappedLines.push(current.trimEnd());
                current = word.trimStart();
            } else {
                current = test;
            }
        }
        if (current) wrappedLines.push(current);
    }

    if (wrappedLines.length === 0) wrappedLines.push('(Dokumen kosong)');

    const pages = [];
    for (let i = 0; i < wrappedLines.length && pages.length < 10; i += maxLinesPerPage) {
        const slice = wrappedLines.slice(i, i + maxLinesPerPage);
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);

        let y = margin;
        if (title && i === 0) {
            ctx.fillStyle = '#111827';
            ctx.font = 'bold 26px sans-serif';
            ctx.fillText(title.slice(0, 60), margin, y + 24);
            y += 52;
        }

        ctx.fillStyle = '#1f2937';
        ctx.font = '22px sans-serif';
        for (const line of slice) {
            ctx.fillText(line, margin, y + 22);
            y += lineHeight;
        }

        pages.push(canvas.toBuffer('image/png'));
    }

    return pages;
}

async function tryImport(specifier) {
    try {
        return await import(specifier);
    } catch {
        return null;
    }
}

async function renderPdfWithPdfJs(pdfBuffer, { whiteBg = false } = {}) {
    const pdfjsLib = (await tryImport('pdfjs-dist/legacy/build/pdf.mjs')) || (await tryImport('pdfjs-dist'));
    if (!pdfjsLib?.getDocument) return null;

    const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(pdfBuffer),
        useSystemFonts: true,
        disableFontFace: true,
        verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const total = Math.min(pdfDoc.numPages || 0, 10);
    const pages = [];

    try {
        for (let pageNum = 1; pageNum <= total; pageNum++) {
            const page = await pdfDoc.getPage(pageNum);
            const viewport = page.getViewport({ scale: 2.0 });
            const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
            const ctx = canvas.getContext('2d');

            if (whiteBg) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
            }

            await page.render({
                canvasContext: ctx,
                viewport,
                background: whiteBg ? '#ffffff' : 'rgba(0,0,0,0)',
            }).promise;
            pages.push(canvas.toBuffer('image/png'));
        }
    } finally {
        await Promise.resolve(pdfDoc.destroy?.()).catch(() => {});
    }

    return pages;
}

async function renderPdfToPngs(pdfBuffer, { whiteBg = false } = {}) {
    const pdfjsPages = await renderPdfWithPdfJs(pdfBuffer, { whiteBg }).catch(() => null);
    if (pdfjsPages && pdfjsPages.length > 0) {
        return pdfjsPages;
    }

    const pdftoppm = await whichBin('pdftoppm');
    const mutool = pdftoppm ? null : await whichBin('mutool');
    if (!pdftoppm && !mutool) {
        throw new Error('Gagal merender PDF: pastikan `pdfjs-dist` terpasang (`npm i pdfjs-dist`) atau `pdftoppm`/`mutool` tersedia.');
    }

    const tmpDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'tomedia-pdf-'));
    try {
        const pdfPath = path.join(tmpDir, 'input.pdf');
        await fsP.writeFile(pdfPath, pdfBuffer);

        if (pdftoppm) {
            await execFileAsync(pdftoppm, ['-png', '-r', '150', '-l', '10', pdfPath, path.join(tmpDir, 'page')], { timeout: 60000 });
        } else {
            await execFileAsync(mutool, ['draw', '-o', path.join(tmpDir, 'page_%d.png'), '-r', '150', pdfPath, '1-10'], { timeout: 60000 });
        }

        const files = (await fsP.readdir(tmpDir))
            .filter((f) => f.endsWith('.png'))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        const pages = [];
        for (const f of files) {
            pages.push(await fsP.readFile(path.join(tmpDir, f)));
        }
        return pages;
    } finally {
        await fsP.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
}

async function extractDocxText(docxBuffer) {
    const tmpDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'tomedia-docx-'));
    try {
        const docxPath = path.join(tmpDir, 'input.docx');
        await fsP.writeFile(docxPath, docxBuffer);
        const { stdout } = await execFileAsync('unzip', ['-p', docxPath, 'word/document.xml'], {
            maxBuffer: 10 * 1024 * 1024,
        });
        return stdout
            .replace(/<\/w:p>/g, '\n')
            .replace(/<w:tab\/>/g, '    ')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .trim();
    } finally {
        await fsP.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
}

async function officeToPngs(buffer, ext, fileName, { whiteBg = false } = {}) {
    if (ext === 'docx') {
        const mammoth = await tryImport('mammoth');
        const extractRawText = mammoth?.extractRawText || mammoth?.default?.extractRawText;
        if (typeof extractRawText === 'function') {
            const { value } = await extractRawText({ buffer });
            return renderTextPagesToPng(value || '', fileName);
        }
    }

    if (ext === 'doc') {
        const wordExtMod = await tryImport('word-extractor');
        const WordExtractor = wordExtMod?.default || wordExtMod;
        if (typeof WordExtractor === 'function') {
            const extractor = new WordExtractor();
            const doc = await extractor.extract(buffer);
            return renderTextPagesToPng(doc.getBody() || '', fileName);
        }
    }

    const soffice = (await whichBin('libreoffice')) || (await whichBin('soffice'));
    if (soffice) {
        const tmpDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'tomedia-office-'));
        try {
            const inPath = path.join(tmpDir, `input.${ext}`);
            await fsP.writeFile(inPath, buffer);
            await execFileAsync(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', tmpDir, inPath], { timeout: 60000 });
            const pdfBuffer = await fsP.readFile(path.join(tmpDir, 'input.pdf'));
            return await renderPdfToPngs(pdfBuffer, { whiteBg });
        } finally {
            await fsP.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
    }

    if (ext === 'docx') {
        const text = await extractDocxText(buffer);
        return renderTextPagesToPng(text, fileName);
    }

    throw new Error('`word-extractor` belum terpasang (`npm i word-extractor`) dan LibreOffice tidak ditemukan untuk file `.doc`.');
}

async function sendPages(sock, from, m, pages, label) {
    if (!pages.length) throw new Error('Tidak ada halaman yang berhasil dikonversi.');
    if (pages.length >= 2) {
        try {
            await sendAlbumMessage(
                sock,
                from,
                pages.slice(0, 10).map((buf, idx) => ({
                    image: buf,
                    ...(idx === 0 ? { caption: `✨ *${label}* (${pages.length} halaman)` } : {}),
                }))
            );
            return;
        } catch {
            // Fallback kirim satu per satu jika album gagal
        }
    }
    for (let i = 0; i < pages.length; i++) {
        await sock.sendMessage(
            from,
            {
                image: pages[i],
                caption: pages.length > 1 ? `📄 *${label}* (${i + 1}/${pages.length})` : `✨ *${label}*`,
            },
            { quoted: m }
        );
    }
}

export default {
    name: 'tomedia',
    aliases: ['tomed', 'toimg'],

    async execute({ sock, from, m, args = [], unwrapMessage, downloadContentFromMessage, sharp }) {
        const whiteBg = args.some((a) => ['-n', '-normal', '--normal'].includes(String(a).toLowerCase()));
        const contextInfo = m.message?.extendedTextMessage?.contextInfo;
        const rawQuoted = contextInfo?.quotedMessage ? unwrapMessage(contextInfo.quotedMessage) : null;
        const target = normalizeMessageContent(rawQuoted || m.message);
        const type = getContentType(target);

        const isSticker = type === 'stickerMessage';
        const isDoc = type === 'documentMessage' || type === 'documentWithCaptionMessage';

        if (!isSticker && !isDoc) {
            await sock.sendMessage(
                from,
                { text: '❌ Reply stiker (statis/GIF) atau dokumen (.pdf, .docx, .txt, gambar/video/audio) dengan `.tomedia` / `.tomed`.' },
                { quoted: m }
            );
            return;
        }

        await sock.sendMessage(from, { react: { text: '⏳', key: m.key } });

        try {
            if (typeof sock.refreshMediaConn === 'function') {
                await sock.refreshMediaConn(true).catch(() => {});
            }

            if (isSticker) {
                const stickerMsg = target.stickerMessage;
                const buffer = await downloadStream(downloadContentFromMessage, stickerMsg, 'sticker');
                const meta = await sharp(buffer, { animated: true }).metadata().catch(() => ({}));
                const isAnimated = Boolean(stickerMsg.isAnimated || (meta.pages && meta.pages > 1));

                if (isAnimated && (meta.pages || 1) > 1) {
                    const mp4Buffer = await animatedWebpToMp4(buffer, sharp);
                    await sock.sendMessage(
                        from,
                        { video: mp4Buffer, mimetype: 'video/mp4', caption: '✨ *Stiker animasi diubah menjadi video*' },
                        { quoted: m }
                    );
                } else {
                    const imageBuffer = await sharp(buffer, { page: 0 }).png().toBuffer();
                    await sock.sendMessage(
                        from,
                        { image: imageBuffer, caption: '✨ *Stiker berhasil diubah menjadi foto*' },
                        { quoted: m }
                    );
                }
                await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
                return;
            }

            const docMsg = target.documentWithCaptionMessage?.message?.documentMessage || target.documentMessage;
            const fileName = docMsg.fileName || 'file';
            const ext = path.extname(fileName).replace('.', '').toLowerCase();
            const mime = (docMsg.mimetype || '').toLowerCase();
            const buffer = await downloadStream(downloadContentFromMessage, docMsg, 'document');

            if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
                const imgBuf = await sharp(buffer, { page: 0 }).png().toBuffer();
                await sock.sendMessage(from, { image: imgBuf, caption: `✨ *${fileName}*` }, { quoted: m });
            } else if (mime.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov'].includes(ext)) {
                await sock.sendMessage(from, { video: buffer, caption: `✨ *${fileName}*` }, { quoted: m });
            } else if (mime.startsWith('audio/') || ['mp3', 'ogg', 'wav', 'm4a', 'opus'].includes(ext)) {
                await sock.sendMessage(from, { audio: buffer, mimetype: mime || 'audio/mpeg' }, { quoted: m });
            } else if (ext === 'pdf' || mime === 'application/pdf') {
                const pages = await renderPdfToPngs(buffer, { whiteBg });
                await sendPages(sock, from, m, pages, fileName);
            } else if (['doc', 'docx'].includes(ext) || mime.includes('wordprocessingml') || mime === 'application/msword') {
                const pages = await officeToPngs(buffer, ext || 'docx', fileName, { whiteBg });
                await sendPages(sock, from, m, pages, fileName);
            } else if (
                mime.startsWith('text/') ||
                ['txt', 'md', 'json', 'csv', 'log', 'js', 'ts', 'py', 'html', 'xml', 'yml', 'yaml'].includes(ext)
            ) {
                const pages = renderTextPagesToPng(buffer.toString('utf8'), fileName);
                await sendPages(sock, from, m, pages, fileName);
            } else {
                throw new Error(`Format dokumen \`${ext || mime || 'unknown'}\` belum didukung.`);
            }

            await sock.sendMessage(from, { react: { text: '✅', key: m.key } });
        } catch (err) {
            console.error('[TOMEDIA ERROR]', err);
            await sock.sendMessage(from, { react: { text: '❌', key: m.key } });
            await sock.sendMessage(from, { text: `❌ Gagal mengonversi media: ${err.message}` }, { quoted: m });
        }
    },
};
