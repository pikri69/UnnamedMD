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
const MAX_ANIMATED_BYTES = 480 * 1024;

const StickerClass = WSF?.Sticker || WSF?.default?.Sticker;

function hasVp8xAlpha(buf) {
    return isWebpBuffer(buf) &&
        buf.length >= 21 &&
        buf.subarray(12, 16).toString('ascii') === 'VP8X' &&
        (buf[20] & 0x10) !== 0;
}

function restoreVp8xAlpha(buf, hadAlpha) {
    if (hadAlpha && buf.length >= 21 && buf.subarray(12, 16).toString('ascii') === 'VP8X') {
        buf[20] |= 0x10;
    }
    return buf;
}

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

    const hadAlpha = hasVp8xAlpha(webpSticker);
    const load = typeof img.loadBuffer === 'function' ? img.loadBuffer.bind(img) : img.load.bind(img);
    const save = typeof img.saveBuffer === 'function' ? img.saveBuffer.bind(img) : img.save.bind(img, null);

    await load(webpSticker);
    img.exif = exif;
    return restoreVp8xAlpha(await save(), hadAlpha);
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

function runCmd(bin, args) {
    return new Promise((resolve, reject) => {
        const p = spawn(bin, args);
        let errLog = '';
        p.stderr.on('data', (d) => (errLog += d.toString()));
        p.on('error', reject);
        p.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`${bin} exit ${code}: ${errLog.slice(-300)}`));
        });
    });
}

async function editAnimatedWebpFrames(webpBuf, { delayMs = null, trimLastFrame = false } = {}) {
    const img = new webp.Image();
    const hadAlpha = hasVp8xAlpha(webpBuf);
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
        return restoreVp8xAlpha(await save(), hadAlpha);
    }
    return webpBuf;
}

export async function ffmpegVideoToWebp(
    mediaBuffer,
    { crop = false, fps = 10, maxDuration = 60, quality = 65, trimLastFrame = false, maxFrameDelayMs = null } = {}
) {
    const safeFps = Math.max(1, Math.min(15, Number(fps) || 10));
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
    const outPath = path.join(TMP_DIR, `${id}.webp`);

    await fs.mkdir(framesDir, { recursive: true });
    await fs.writeFile(inPath, mediaBuffer);

    const scaleFilter = crop
        ? 'scale=512:512:flags=lanczos:force_original_aspect_ratio=increase,crop=512:512:(iw-512)/2:(ih-512)/2,format=rgba,setsar=1'
        : 'scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1';

    const outPattern = path.join(framesDir, 'frame_%04d.png');
    const durationLimit = Number(maxDuration);

    try {
        await runCmd('ffmpeg', [
            '-y',
            '-i', inPath,
            ...(Number.isFinite(durationLimit) && durationLimit > 0 ? ['-t', String(durationLimit)] : []),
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

        const attempts = keepFiles.length > 50
            ? [
                { q: Math.min(quality, 50), stride: Math.max(2, Math.ceil(keepFiles.length / 60)) },
                { q: Math.min(quality, 30), stride: Math.max(2, Math.ceil(keepFiles.length / 45)) },
                { q: 15, stride: Math.max(3, Math.ceil(keepFiles.length / 35)) },
                { q: 10, stride: Math.max(4, Math.ceil(keepFiles.length / 25)) }
            ]
            : [
                { q: quality, stride: 1 },
                { q: Math.min(quality, 40), stride: 1 },
                { q: 20, stride: 2 },
                { q: 10, stride: 3 }
            ];

        let resultBuf = null;
        for (let a = 0; a < attempts.length; a++) {
            const { q, stride } = attempts[a];
            const subset = keepFiles.filter((_, idx) => idx % stride === 0);
            if (!subset.length) continue;

            const muxArgs = [];
            const frameFiles = [];
            const delay = Math.max(20, Math.round(finalDelay * stride));

            for (let i = 0; i < subset.length; i++) {
                const pngPath = path.join(framesDir, subset[i]);
                const webpFramePath = path.join(framesDir, `f_${a}_${String(i).padStart(4, '0')}.webp`);

                await sharp(pngPath)
                    .webp({ quality: q, effort: 3 })
                    .toFile(webpFramePath);

                frameFiles.push(webpFramePath);
                muxArgs.push('-frame', webpFramePath, `+${delay}+0+0+1-b`);
            }

            if (frameFiles.length === 1) {
                resultBuf = await fs.readFile(frameFiles[0]);
            } else {
                muxArgs.push('-loop', '0', '-bgcolor', '0,0,0,0', '-o', outPath);
                await runCmd('webpmux', muxArgs);
                resultBuf = await fs.readFile(outPath);
            }

            for (const f of frameFiles) {
                await fs.rm(f, { force: true }).catch(() => {});
            }

            if (resultBuf.length <= MAX_ANIMATED_BYTES) {
                break;
            }
        }

        return resultBuf;
    } finally {
        await fs.rm(inPath, { force: true }).catch(() => {});
        await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {});
        await fs.rm(outPath, { force: true }).catch(() => {});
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
        maxDuration = 300,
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
    } catch (err) {
        console.warn('[STICKER] WSF fallback:', err?.message || err);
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
