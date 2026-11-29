import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WSF, { StickerTypes } from 'wa-sticker-formatter';
import webp from 'node-webpmux';
import sharp from 'sharp';
import axios from 'axios';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.resolve(__dirname, '..', process.env.TMP_DIR || 'tmp');

const DEFAULT_PACK = process.env.STICKER_PACKNAME || 'UnnamedMD';
const DEFAULT_AUTHOR = process.env.STICKER_AUTHOR || 'Bot';

const StickerClass = WSF?.Sticker || WSF?.default?.Sticker;

export async function addExif(
    webpSticker,
    packname = DEFAULT_PACK,
    author = DEFAULT_AUTHOR,
    categories = [''],
    extra = {}
) {
    const img = new webp.Image();
    const stickerPackId = crypto.randomBytes(32).toString('hex');
    const json = {
        'sticker-pack-id': stickerPackId,
        'sticker-pack-name': String(packname),
        'sticker-pack-publisher': String(author),
        'emojis': Array.isArray(categories) ? categories : [String(categories)],
        ...extra
    };

    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);

    const load = typeof img.loadBuffer === 'function' ? img.loadBuffer.bind(img) : img.load.bind(img);
    const save = typeof img.saveBuffer === 'function' ? img.saveBuffer.bind(img) : img.save.bind(img, null);

    await load(webpSticker);
    img.exif = exif;
    return await save();
}

function isWebpBuffer(buf) {
    return Buffer.isBuffer(buf) &&
        buf.length >= 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP';
}

function isAnimatedWebpBuffer(buf) {
    return isWebpBuffer(buf) && buf.includes(Buffer.from('ANIM'));
}

function isAnimatedBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
    if (buf.subarray(0, 3).toString('ascii') === 'GIF') return true;
    if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return true;
    if (buf.subarray(0, 4).toString('hex') === '1a45dfa3') return true;
    if (isAnimatedWebpBuffer(buf)) return true;
    return false;
}

async function sharpImageToWebp(mediaBuffer, { type = 'full', quality = 80, background = '#00000000' } = {}) {
    const t = String(type).toLowerCase();
    const isCrop = t === 'crop' || t === 'cropped' || t === 'circle' || t === 'rounded';

    let pipeline = sharp(mediaBuffer, { animated: true }).resize(512, 512, {
        fit: isCrop ? 'cover' : 'contain',
        background
    });

    if (t === 'circle' || t === 'rounded') {
        const radius = t === 'circle' ? 256 : 64;
        const mask = Buffer.from(
            `<svg width="512" height="512"><rect x="0" y="0" width="512" height="512" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`
        );
        pipeline = pipeline.composite([{ input: mask, blend: 'dest-in' }]);
    }

    return await pipeline.webp({ quality, effort: 4 }).toBuffer();
}

function runFf(args) {
    return new Promise((resolve, reject) => {
        const ff = spawn('ffmpeg', args);
        let errLog = '';
        ff.stderr.on('data', (d) => (errLog += d.toString()));
        ff.on('error', reject);
        ff.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`FFmpeg exit ${code}: ${errLog.slice(-300)}`));
        });
    });
}

async function editAnimatedWebpFrames(webpBuf, { delayMs = null, trimLastFrame = false } = {}) {
    const img = new webp.Image();
    const load = typeof img.loadBuffer === 'function' ? img.loadBuffer.bind(img) : img.load.bind(img);
    const save = typeof img.saveBuffer === 'function' ? img.saveBuffer.bind(img) : img.save.bind(img, null);

    await load(webpBuf);
    if (Array.isArray(img.frames) && img.frames.length > 0) {
        if (trimLastFrame && img.frames.length > 1) {
            img.frames.pop();
        }
        if (typeof delayMs === 'number' && delayMs > 0) {
            for (const frame of img.frames) {
                frame.delay = delayMs;
            }
        }
        return await save();
    }
    return webpBuf;
}

export async function ffmpegVideoToWebp(
    mediaBuffer,
    { crop = false, fps = 5, maxDuration = 8, quality = 70, trimLastFrame = false, maxFrameDelayMs = null } = {}
) {
    const safeFps = Math.max(1, Number(fps) || 5);
    const defaultDelay = Math.max(20, Math.round(1000 / safeFps));
    const finalDelay = typeof maxFrameDelayMs === 'number' && maxFrameDelayMs > 0
        ? Math.min(defaultDelay, maxFrameDelayMs)
        : defaultDelay;

    if (isAnimatedWebpBuffer(mediaBuffer)) {
        const resized = await sharp(mediaBuffer, { animated: true })
            .resize(512, 512, {
                fit: crop ? 'cover' : 'contain',
                background: { r: 0, g: 0, b: 0, alpha: 0 }
            })
            .webp({ quality, effort: 4 })
            .toBuffer();

        return await editAnimatedWebpFrames(resized, {
            delayMs: finalDelay,
            trimLastFrame
        });
    }

    await fs.mkdir(TMP_DIR, { recursive: true });
    const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inPath = path.join(TMP_DIR, `${id}.bin`);
    const framesDir = path.join(TMP_DIR, `${id}_frames`);

    await fs.mkdir(framesDir, { recursive: true });
    await fs.writeFile(inPath, mediaBuffer);

    const scaleFilter = crop
        ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1'
        : 'scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1';

    const outPattern = path.join(framesDir, 'frame_%04d.png');

    try {
        await runFf([
            '-y',
            '-t', String(maxDuration),
            '-i', inPath,
            '-vf', `fps=${safeFps},${scaleFilter}`,
            '-pix_fmt', 'rgba',
            outPattern
        ]);

        const files = (await fs.readdir(framesDir))
            .filter((f) => f.endsWith('.png'))
            .sort();

        if (!files.length) {
            throw new Error('Tidak ada frame yang berhasil diekstrak dari media.');
        }

        const keepFiles = trimLastFrame && files.length > 1
            ? files.slice(0, -1)
            : files;

        if (typeof StickerClass === 'function') {
            const trimDurationSec = trimLastFrame && files.length > 1
                ? Math.max(0.2, keepFiles.length / safeFps)
                : maxDuration;

            const trimmedMediaPath = path.join(TMP_DIR, `${id}_trimmed.mp4`);
            const encodedOk = await runFf([
                '-y',
                '-t', String(trimDurationSec),
                '-i', inPath,
                '-vf', `fps=${safeFps},${scaleFilter}`,
                '-c:v', 'libx264',
                '-pix_fmt', 'yuv420p',
                '-an',
                trimmedMediaPath
            ]).then(() => true).catch(() => false);

            if (encodedOk) {
                try {
                    const trimmedBuf = await fs.readFile(trimmedMediaPath);
                    const stiker = new StickerClass(trimmedBuf, {
                        pack: DEFAULT_PACK,
                        author: DEFAULT_AUTHOR,
                        type: crop ? StickerTypes.CROPPED : StickerTypes.FULL,
                        quality
                    });
                    const builtWebp = await stiker.toBuffer();
                    return await editAnimatedWebpFrames(builtWebp, { delayMs: finalDelay });
                } finally {
                    await fs.rm(trimmedMediaPath, { force: true }).catch(() => {});
                }
            }
        }

        const firstFrame = path.join(framesDir, keepFiles[0]);
        return await sharp(firstFrame)
            .resize(512, 512, {
                fit: crop ? 'cover' : 'contain',
                background: { r: 0, g: 0, b: 0, alpha: 0 }
            })
            .webp({ quality, effort: 4 })
            .toBuffer();
    } finally {
        await fs.rm(inPath, { force: true }).catch(() => {});
        await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {});
    }
}

export async function sticker(input, options = {}) {
    const {
        packname = DEFAULT_PACK,
        author = DEFAULT_AUTHOR,
        categories = [''],
        type = 'full',
        quality = 75,
        background = '#00000000',
        extra = {},
        fps = 12,
        maxDuration = 8,
        forceFfmpeg = false,
        trimLastFrame = false,
        maxFrameDelayMs = null
    } = options;

    let media = input;
    if (typeof input === 'string' && /^https?:\/\//i.test(input)) {
        const res = await axios.get(input, { responseType: 'arraybuffer', timeout: 20000 });
        media = Buffer.from(res.data);
    }

    if (!forceFfmpeg && Buffer.isBuffer(media) && isWebpBuffer(media) && type === 'full') {
        return await addExif(media, packname, author, categories, extra);
    }

    const typeMap = {
        full: StickerTypes.FULL,
        crop: StickerTypes.CROPPED,
        cropped: StickerTypes.CROPPED,
        circle: StickerTypes.CIRCLE,
        rounded: StickerTypes.ROUNDED,
        default: StickerTypes.DEFAULT
    };

    if (forceFfmpeg) {
        const buf = Buffer.isBuffer(media) ? media : await fs.readFile(media);
        const rawWebp = isAnimatedBuffer(buf)
            ? await ffmpegVideoToWebp(buf, {
                crop: type === 'crop' || type === 'cropped',
                fps,
                maxDuration,
                quality,
                trimLastFrame,
                maxFrameDelayMs
            })
            : await sharpImageToWebp(buf, { type, quality, background });

        return await addExif(rawWebp, packname, author, categories, extra);
    }

    try {
        if (typeof StickerClass !== 'function') {
            throw new Error('WSF.Sticker tidak tersedia');
        }

        const stiker = new StickerClass(media, {
            pack: String(packname),
            author: String(author),
            type: typeMap[String(type).toLowerCase()] || StickerTypes.FULL,
            categories: Array.isArray(categories) ? categories : [String(categories)],
            quality,
            background
        });

        const webpBuf = await stiker.toBuffer();

        if (Object.keys(extra).length > 0) {
            return await addExif(webpBuf, packname, author, categories, extra);
        }

        return webpBuf;
    } catch {
        const buf = Buffer.isBuffer(media) ? media : await fs.readFile(media);
        const rawWebp = isAnimatedBuffer(buf)
            ? await ffmpegVideoToWebp(buf, {
                crop: type === 'crop' || type === 'cropped',
                fps,
                maxDuration,
                quality,
                trimLastFrame,
                maxFrameDelayMs
            })
            : await sharpImageToWebp(buf, { type, quality, background });

        return await addExif(rawWebp, packname, author, categories, extra);
    }
}

export { StickerTypes };

export default {
    sticker,
    addExif,
    ffmpegVideoToWebp,
    StickerTypes
};
