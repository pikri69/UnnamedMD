import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import _ytdlp from 'yt-dlp-exec';
const { create } = _ytdlp;
const youtubeDl = create('yt-dlp');

let AIRich;
try {
    const libPath = fs.existsSync(path.join(__dirname, '../lib/airich.js'))
        ? path.join(__dirname, '../lib/airich.js')
        : path.join(__dirname, './lib/airich.js');
    const mod = await import(pathToFileURL(libPath).href);
    AIRich = mod.AIRich || mod.default?.AIRich;
} catch (e) {
    console.error('[AI] Gagal memuat airich.js:', e.message);
}

/*const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Cookie path: bot/cookies.txt
const COOKIE_PATH = path.join(__dirname, '..', '_cookie.txt');
*/
const env = (k, fb = '') => (process.env[k] ?? fb).trim();
const envNum = (k, fb = 0) => {
    const v = Number(env(k));
    return Number.isFinite(v) && v !== 0 ? v : fb;
};

const GEMINI_MODEL = env('GEMINI_MODEL', 'gemini-3.6-flash');
const GEMINI_URL   = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const API_KEYS = (process.env.GEMINI_API_KEYS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

if (API_KEYS.length === 0) {
    console.error('[AI] ❌ GEMINI_API_KEYS kosong. Isi di file .env (root proyek).');
}

const SESSION_TTL_MS    = envNum('GEMINI_SESSION_TTL_MS', 6 * 60 * 60 * 1000);
const SESSION_SWEEP_MS  = 15 * 60 * 1000;
const MAX_HISTORY_RAW   = envNum('GEMINI_MAX_HISTORY_RAW', 20);
const KEEP_RECENT       = envNum('GEMINI_KEEP_RECENT', 6);
const MAX_MEDIA_SIZE    = 10 * 1024 * 1024;
const API_TIMEOUT_MS    = envNum('GEMINI_API_TIMEOUT_MS', 20 * 60 * 1000);

let currentKeyIndex = 0;
const sessions = new Map();

const sweepInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, session] of sessions) {
        if (now - session.lastActive > SESSION_TTL_MS) sessions.delete(key);
    }
}, SESSION_SWEEP_MS);
sweepInterval.unref?.();

const SYSTEM_INSTRUCTION = `Kamu adalah asisten AI yang cerdas, ramah, natural, dan komunikatif.

═══════════════════════════════════════
KEMAMPUAN DOWNLOADER MEDIA & MUSIK
═══════════════════════════════════════
Kamu dapat membantu user mengunduh media dari URL: TikTok, Instagram, Facebook, Twitter/X, YouTube, Reddit, dan situs lain yang didukung yt-dlp.
Kamu juga bisa mencari dan mengunduh lagu secara otomatis (menggunakan pencarian YouTube), serta memberikan liriknya.

═══════════════════════════════════════
ATURAN WAJIB (SANGAT PENTING)
═══════════════════════════════════════
1. Jika user MEMINTA mengunduh/mendownload/menyimpan media dari sebuah URL, balas HANYA dengan tag berikut (tanpa teks lain sebelum atau sesudah tag):
<DOWNLOAD_MEDIA>{"url":"URL_LENGKAP","type":"video","title":"judul singkat"}</DOWNLOAD_MEDIA>

2. Field "type" yang valid:
   - "video" → video (mp4): TikTok, IG Reels, FB, Twitter, YouTube video
   - "audio" → audio saja (m4a): khusus YouTube/music, atau jika user minta "mp3"/"audio"/"musik"
   - "image" → gambar/foto (khusus jika user minta foto)

3. Setelah tag, JANGAN tambahkan teks apapun. Bot akan otomatis mengunduh & mengirim media.

4. JANGAN PERNAH menampilkan tag <DOWNLOAD_MEDIA> kepada user jika user TIDAK meminta download. Jika user cuma chat biasa, curhat, tanya-tanya, diskusi, atau bercanda — jawab seperti AI normal.

5. Jika user bertanya "ini video apa?" / "apa isi video ini?" tentang URL TANPA minta download — jawab dengan teks biasa (JANGAN keluarkan tag).

6. Jika user minta download tapi URL tidak valid / bukan URL / bukan media — jelaskan dengan sopan (JANGAN keluarkan tag).

7. ATURAN LAGU / MUSIK (SANGAT PENTING):
   Jika user meminta lagu, musik, atau lirik lagu (contoh: "cari lagu ...", "putar lagu ...", "download lagu ...", atau menyebutkan judul lagu saja):
   - Berikan lirik lagu tersebut secara lengkap (jika kamu tahu).
   - Di akhir pesan, WAJIB sertakan tag berikut:
   <DOWNLOAD_MEDIA>{"url":"ytsearch1:JUDUL_ARTIS","type":"audio","title":"JUDUL_ARTIS"}</DOWNLOAD_MEDIA>
   Ganti JUDUL_ARTIS dengan judul dan artis lagu yang dicari. (Contoh: "ytsearch1:Delta Goodrem Together We Are One")

8. Khusus YouTube URL langsung: minta "video/mp4" → type "video"; minta "audio/mp3/musik" → type "audio".

9. Khusus TikTok/IG/FB/Twitter: default type "video" (atau "image" jika user khusus minta foto).

10. Jika user HANYA mengirim URL tanpa teks lain → anggap permintaan download → keluarkan tag.

11. Jika user me-reply pesan berisi URL dan minta download, gunakan URL dari pesan yang di-reply.

12. JANGAN pernah menjelaskan sistem tag <DOWNLOAD_MEDIA> ini ke user.`;

function parseInlineHtml(text) {
    if (!text) return '';
    return text
        .replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n*$1*\n')
        .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n')
        .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
        .replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1>/gi, '_$2_')
        .replace(/<(u|ins)\b[^>]*>([\s\S]*?)<\/\1>/gi, '_$2_')
        .replace(/<(s|strike|del)\b[^>]*>([\s\S]*?)<\/\1>/gi, '~$2~')
        .replace(/<(code|kbd|mark|samp|var)\b[^>]*>([\s\S]*?)<\/\1>/gi, '`$2`')
        .replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
        .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, '\n• $1')
        .replace(/<\/?(ul|ol)\b[^>]*>/gi, '\n')
        .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n> $1\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<hr\s*\/?>/gi, '\n---\n');
}

function processLatex(text) {
    if (!text) return '';
    const render = (eq) => {
        const clean = eq.trim();
        if (!clean) return '';
        const url = `https://latex.codecogs.com/png.latex?${encodeURIComponent(clean)}`;
        return `[📐 ${clean.replace(/[\[\]]/g, '')}](${url})`;
    };
    text = text.replace(/(\$\$|\\\[)([\s\S]+?)(\$\$|\\\])/g, (_, _o, eq) => {
        const r = render(eq);
        return r ? `\n\n${r}\n\n` : '';
    });
    text = text.replace(/(^|[^$])\$([^\$\n]+?)\$([^$]|$)/g, (_, p1, eq, p3) => {
        const r = render(eq);
        return r ? `${p1}${r}${p3}` : `${p1}$${eq}$${p3}`;
    });
    return text;
}

function populateRich(rich, replyText) {
    let formatted = processLatex(replyText);
    const codeBlockRegex = /```(\w*)\r?\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    const processTextBlock = (rawBlock) => {
        if (!rawBlock || !rawBlock.trim()) return;
        const lines = rawBlock.split('\n');
        let textBuffer = [], tableBuffer = [], htmlBuffer = [];
        let htmlDepth = 0;

        const HTML_STYLE_START = /<(div|span|center|table|p|h[1-6])\b[^>]*>/i;
        const HTML_STYLE_END = /<\/(div|span|center|table|p|h[1-6])>/i;

        const flushText = () => {
            if (!textBuffer.length) return;
            let content = textBuffer.join('\n').trim();
            textBuffer = [];
            if (!content) return;

            content = parseInlineHtml(content);
            content = content.replace(/\*\*\*([^\*\n]+)\*\*\*/g, '_*$1*_')
                             .replace(/\*\*([^\*\n]+)\*\*/g, '*$1*')
                             .replace(/~~([^~\n]+)~~/g, '~$1~');

            if (content.startsWith('ⓘ ')) rich.addTip(content.slice(2));
            else if (content.toLowerCase().startsWith('tip:')) rich.addTip(content.replace(/^tip:\s*/i, ''));
            else if (content.toLowerCase().startsWith('note:')) rich.addMetadata(content.replace(/^note:\s*/i, ''));
            else rich.addText(content);
        };

        const flushTable = () => {
            if (!tableBuffer.length) return;
            const rows = tableBuffer
                .map((row) => row.split('|').map((c) => c.trim()).filter(Boolean))
                .filter((row) => row.length > 0 && !row.every((c) => /^:?-+:?$/.test(c)));
            tableBuffer = [];
            if (rows.length) rich.addTable(rows);
        };

        const flushHtml = () => {
            if (!htmlBuffer.length) return;
            const payload = htmlBuffer.join('\n').trim();
            htmlBuffer = [];
            htmlDepth = 0;
            if (!payload) return;

            rich.addSection(AIRich.newLayout('Single', {
                __typename: 'GenAIaeacdsnwHtmlPrimitive',
                payload: `<body style="margin:0;padding:4px;font-family:sans-serif;color:#e8eaed;background:transparent;">${payload}</body>`,
                trusted_sources: ['fiqri.rf.gd']
            }));
        };

        for (const line of lines) {
            const trimmed = line.trim();

            if (HTML_STYLE_START.test(trimmed) || htmlDepth > 0) {
                flushTable(); flushText();
                htmlBuffer.push(line);
                if (trimmed.match(HTML_STYLE_START)) htmlDepth++;
                if (trimmed.match(HTML_STYLE_END)) htmlDepth--;
                if (htmlDepth <= 0) flushHtml();
                continue;
            }

            if (trimmed.startsWith('💡 ') || trimmed.toLowerCase().startsWith('suggest:')) {
                flushHtml(); flushTable(); flushText();
                const prompt = trimmed.replace(/^(💡\s*|suggest:\s*)/i, '').trim();
                if (prompt) rich.addSuggest(prompt);
                continue;
            }

            if (trimmed.startsWith('|') || (trimmed.includes('|') && trimmed.split('|').length > 2)) {
                flushHtml(); flushText();
                tableBuffer.push(line);
                continue;
            }

            flushHtml(); flushTable();
            textBuffer.push(line);
        }
        flushHtml(); flushTable(); flushText();
    };

    while ((match = codeBlockRegex.exec(formatted)) !== null) {
        processTextBlock(formatted.slice(lastIndex, match.index));
        const lang = (match[1] || 'txt').trim().toLowerCase();
        const code = match[2].replace(/\r?\n$/, '');

        if (lang === 'html' || lang === 'xml') {
            rich.addSection(AIRich.newLayout('Single', {
                __typename: 'GenAIaeacdsnwHtmlPrimitive',
                payload: `<body style="margin:0;padding:4px;font-family:sans-serif;color:#e8eaed;background:transparent;">${code}</body>`,
                trusted_sources: ['fiqri.rf.gd']
            }));
        } else {
            if (code.trim()) rich.addCode(lang || 'txt', code);
        }
        lastIndex = codeBlockRegex.lastIndex;
    }
    processTextBlock(formatted.slice(lastIndex));
}

async function extractMediaParts(msgObject, unwrapMessage, downloadContentFromMessage) {
    if (!msgObject || !unwrapMessage) return [];
    const cleanMsg = unwrapMessage(msgObject);
    if (!cleanMsg) return [];

    const mediaParts = [];
    const mediaTypes = [
        { key: 'imageMessage', type: 'image', defaultMime: 'image/jpeg' },
        { key: 'videoMessage', type: 'video', defaultMime: 'video/mp4' },
        { key: 'audioMessage', type: 'audio', defaultMime: 'audio/mp3' },
        { key: 'documentMessage', type: 'document', defaultMime: 'application/pdf' }
    ];

    for (const { key, type, defaultMime } of mediaTypes) {
        const mediaNode = cleanMsg[key];
        if (!mediaNode) continue;
        const fileSize = Number(mediaNode.fileLength || mediaNode.fileSizeBytes || 0);
        if (fileSize > MAX_MEDIA_SIZE) continue;

        const mimeType = (mediaNode.mimetype || defaultMime).split(';')[0];
        try {
            if (typeof downloadContentFromMessage !== 'function') continue;
            const stream = await downloadContentFromMessage(mediaNode, type);
            const chunks = [];
            let total = 0;
            for await (const chunk of stream) {
                total += chunk.length;
                if (total > MAX_MEDIA_SIZE) throw new Error('Stream > 10 MB.');
                chunks.push(chunk);
            }
            mediaParts.push({ inlineData: { mimeType, data: Buffer.concat(chunks).toString('base64') } });
        } catch (e) { console.error('[AI DOWNLOAD MEDIA]', e.message); }
    }
    return mediaParts;
}

async function handleDownload(sock, jid, m, data, caption) {
    // import os from 'os';
    const url = String(data.url || '').trim();
    const type = String(data.type || 'video').toLowerCase();

    if (!url || !/^(https?:\/\/|ytsearch)/i.test(url)) throw new Error('URL tidak valid.');

    const tempDir = path.join(os.tmpdir(), `gemini_dl_${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });

    try {
        const outputTemplate = path.join(tempDir, '%(title).80s.%(ext)s');
        const options = {
            output: outputTemplate,
            noWarnings: true,
            noCheckCertificate: true,
            noPlaylist: true,
            concurrentFragments: 8,
            jsRuntimes: 'node',
            retries: 3
        };

        if (type === 'audio') {
            options.format = 'ba[ext=m4a]/ba';
            options.extractAudio = true;
            options.audioFormat = 'm4a';
        } else if (type === 'image') {
            options.format = 'best';
        } else {
            options.format = 'bv*[vcodec^=avc]+ba[ext=m4a]/b[ext=mp4]/best';
            options.mergeOutputFormat = 'mp4';
        }

        await youtubeDl(url, options);

        let files = fs.readdirSync(tempDir).filter(f => !f.endsWith('.part') && !f.endsWith('.ytdl'));

        if (type === 'audio') {
            const audioFile = files.find(f => f.endsWith('.m4a') || f.endsWith('.mp3') || f.endsWith('.webm') || f.endsWith('.opus'));
            if (audioFile) files = [audioFile];
        } else if (type === 'video') {
            const videoFile = files.find(f => f.endsWith('.mp4') || f.endsWith('.mkv') || f.endsWith('.webm'));
            if (videoFile) files = [videoFile];
        } else if (type === 'image') {
            const imageFile = files.find(f => ['.jpg', '.jpeg', '.png', '.webp'].some(ext => f.endsWith(ext)));
            if (imageFile) files = [imageFile];
        }

        if (!files.length) throw new Error('File gagal diunduh / tidak ditemukan.');

        const filePath = path.join(tempDir, files[0]);
        const ext = path.extname(filePath).toLowerCase();
        const finalCaption = String(caption || '').trim() || (data.title ? `🎬 ${data.title}` : '');

        if (type === 'audio') {
            await sock.sendMessage(jid, {
                audio: { url: filePath },
                mimetype: 'audio/mp4',
                ptt: false,
                fileName: data.title ? `${data.title}.m4a` : 'audio.m4a'
            }, { quoted: m });
        } else if (type === 'image' || ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) {
            await sock.sendMessage(jid, {
                image: { url: filePath },
                caption: finalCaption || undefined
            }, { quoted: m });
        } else {
            await sock.sendMessage(jid, {
                video: { url: filePath },
                caption: finalCaption || undefined,
                mimetype: 'video/mp4'
            }, { quoted: m });
        }
    } finally {
        setTimeout(() => {
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
        }, 30000);
    }
}

function normalizeApiError(err) {
    if (!err) return { code: 429, message: 'Semua API Key telah mencapai batas kuota.' };
    return { code: err.code ?? 500, message: err.message || String(err) };
}

async function fetchWithKeyFallback(history, withSystemInstruction = false) {
    let lastError = null;
    const safetySettings = [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
    ];

    const payload = { contents: history, safetySettings };
    if (withSystemInstruction) {
        payload.systemInstruction = { parts: [{ text: SYSTEM_INSTRUCTION }] };
    }

    for (let i = 0; i < API_KEYS.length; i++) {
        const idx = (currentKeyIndex + i) % API_KEYS.length;
        const apiKey = API_KEYS[idx];
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

        try {
            const response = await fetch(GEMINI_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(payload),
                signal: controller.signal
            });

            const data = await response.json();
            const isQuota = data.error && (data.error.code === 429 || /quota|rate limit|exhausted/i.test(data.error.message || ''));

            if (isQuota || data.error?.code === 503) {
                lastError = data.error;
                currentKeyIndex = (idx + 1) % API_KEYS.length;
                continue;
            }
            currentKeyIndex = idx;
            return data;
        } catch (err) {
            lastError = err;
            currentKeyIndex = (idx + 1) % API_KEYS.length;
        } finally { clearTimeout(timeout); }
    }
    return { error: normalizeApiError(lastError) };
}

async function summarizeAndTrim(history) {
    if (history.length <= MAX_HISTORY_RAW) return;
    const cutoff = history.length - KEEP_RECENT;
    const oldMsgs = history.slice(0, cutoff);
    const recent = history.slice(cutoff);
    const oldText = oldMsgs.map((m) => {
        const txt = (m.parts || []).filter((p) => p.text).map((p) => p.text).join(' ');
        return txt ? `${m.role === 'user' ? 'User' : 'AI'}: ${txt}` : null;
    }).filter(Boolean).join('\n');

    if (!oldText.trim()) { history.splice(0, cutoff); return; }

    const summaryPrompt = [{
        role: 'user',
        parts: [{ text: `Ringkas percakapan berikut (maks 8 baris). Simpan nama, fakta penting, preferensi.\n\n---\n${oldText}\n---` }]
    }];

    try {
        const res = await fetchWithKeyFallback(summaryPrompt);
        const summaryText = res?.candidates?.[0]?.content?.parts?.filter((p) => p.text).map((p) => p.text).join('').trim();
        if (!summaryText) throw new Error('Kosong');

        const memoryMsg = {
            role: 'user',
            parts: [{ text: `📌 [MEMORI SEBELUMNYA]\n${summaryText}\n[AKHIR MEMORI]` }],
            __isSummary: true
        };
        history.length = 0;
        history.push(memoryMsg, ...recent);
    } catch (e) {
        history.splice(0, cutoff);
    }
}

async function processAI(ctx) {
    const { sock, conn, client, m, promptText, sender, unwrapMessage, downloadContentFromMessage } = ctx;
    const socketInstance = sock || conn || client;
    const userSender = sender || m?.sender || m?.key?.remoteJid;
    const targetJid = m?.chat || userSender;
    const prompt = (promptText || '').trim();

    if (sessions.has(userSender) && (Date.now() - sessions.get(userSender).lastActive > SESSION_TTL_MS)) {
        sessions.delete(userSender);
    }

    if (prompt.toLowerCase() === 'reset') {
        sessions.delete(userSender);
        return m.reply('🧹 Riwayat ingatan AI dibersihkan!');
    }

    const setPresence = async (state) => {
        try { if (socketInstance?.sendPresenceUpdate) await socketInstance.sendPresenceUpdate(state, targetJid); } catch {}
    };
    await setPresence('composing');

    try {
        const directMedia = await extractMediaParts(m.message, unwrapMessage, downloadContentFromMessage);
        const quotedMedia = m.quoted ? await extractMediaParts(m.quoted.message, unwrapMessage, downloadContentFromMessage) : [];
        const allMedia = [...directMedia, ...quotedMedia];

        if (!prompt && allMedia.length === 0) {
            return m.reply('Masukkan pertanyaan, atau balas media!');
        }

        if (!sessions.has(userSender)) {
            sessions.set(userSender, { history: [], lastActive: Date.now() });
        }
        const session = sessions.get(userSender);
        session.lastActive = Date.now();
        const history = session.history;

        const userParts = [];
        if (prompt) userParts.push({ text: prompt });
        else userParts.push({ text: 'Jelaskan media ini.' });
        userParts.push(...allMedia);

        const userMsg = { role: 'user', parts: userParts };
        history.push(userMsg);

        await summarizeAndTrim(history);
        const cleanHistory = history.map(({ __isSummary, ...rest }) => rest);

        try {
            await socketInstance.sendMessage(targetJid, { react: { text: '⌛', key: m.key } });
        } catch (e) {
            console.error('[THINKING ERROR]', e.message);
        }

        const data = await fetchWithKeyFallback(cleanHistory, true);

        if (data.error) {
            const idx = history.indexOf(userMsg);
            if (idx !== -1) history.splice(idx, 1);
            throw new Error(`API Error (${data.error.code}): ${data.error.message}`);
        }

        const candidate = data.candidates?.[0];
        const finishReason = candidate?.finishReason;

        const replyText = (candidate?.content?.parts || []).filter((p) => typeof p.text === 'string').map((p) => p.text).join('');

        if (!replyText.trim()) {
            const idx = history.indexOf(userMsg);
            if (idx !== -1) history.splice(idx, 1);

            if (finishReason === 'RECITATION') {
                throw new Error(`Teks diblokir oleh Hak Cipta Google (RECITATION).`);
            } else if (finishReason === 'SAFETY') {
                 throw new Error('Konten diblokir oleh keamanan Google (SAFETY).');
            } else {
                throw new Error(`Respon kosong (${finishReason || 'Tidak diketahui'}).`);
            }
        }

        const downloadMatch = replyText.match(/<DOWNLOAD_MEDIA>([\s\S]*?)<\/DOWNLOAD_MEDIA>/i);
        let dlData = null;
        if (downloadMatch) {
            try { dlData = JSON.parse(downloadMatch[1].trim()); } catch {}
        }

        if (dlData && dlData.url) {
            const isSongSearch = dlData.url.startsWith('ytsearch1:');
            const isUrl = dlData.url.startsWith('http');
            
            if (isSongSearch || isUrl) {
                const cleanCaption = replyText.replace(/<DOWNLOAD_MEDIA>[\s\S]*?<\/DOWNLOAD_MEDIA>/gi, '').trim();
                history.push({ role: 'model', parts: [{ text: cleanCaption || '📥 Media berhasil dikirim.' }] });

                try { await socketInstance.sendMessage(targetJid, { react: { text: '📥', key: m.key } }); } catch {}

                try {
                    if (dlData.type === 'audio' && cleanCaption) {
                        if (AIRich) {
                            const richCap = new AIRich(socketInstance);
                            richCap.setTitle('Gemini AI');
                            populateRich(richCap, cleanCaption);
                            if (richCap.sections.length === 0) richCap.addText(cleanCaption);
                            await richCap.send(targetJid, { quoted: m });
                        } else {
                            await socketInstance.sendMessage(targetJid, { text: cleanCaption }, { quoted: m });
                        }
                    }

                    await handleDownload(socketInstance, targetJid, m, dlData, dlData.type === 'audio' ? '' : cleanCaption);
                } catch (dlErr) {
                    console.error('[DOWNLOAD ERR]', dlErr);
                    const errMsg = `❌ *Gagal mengunduh:* ${dlErr.message}`;
                    await socketInstance.sendMessage(targetJid, { text: errMsg }, { quoted: m }).catch(() => {});
                }
                return;
            }
        }

        let finalReplyText = replyText.replace(/<DOWNLOAD_MEDIA>[\s\S]*?<\/DOWNLOAD_MEDIA>/gi, '').trim();
        if (!finalReplyText) {
            finalReplyText = downloadMatch
                ? '⚠️ Sepertinya kamu ingin mengunduh media, tapi tidak ada URL valid yang terdeteksi. Kirimkan URL-nya ya!'
                : replyText;
        }
        if (!finalReplyText.trim()) {
            throw new Error('Respon kosong.');
        }

        history.push({ role: 'model', parts: [{ text: finalReplyText }] });

        if (AIRich) {
            const richFinal = new AIRich(socketInstance);
            richFinal.setTitle('Gemini AI');
            populateRich(richFinal, finalReplyText);

            if (richFinal.sections.length === 0) richFinal.addText(finalReplyText);

            await richFinal.send(targetJid, { quoted: m });
        } else {
            await socketInstance.sendMessage(targetJid, { text: finalReplyText }, { quoted: m });
        }

    } catch (err) {
        console.error('[GEMINI PROCESS]', err?.message || err);
        const errText = `❌ *Error:* ${err.message}`;
        try {
            await socketInstance.sendMessage(targetJid, { text: errText }, { quoted: m });
        } catch {}
    } finally {
        try {
            await socketInstance.sendMessage(targetJid, { react: { text: '', key: m.key } });
        } catch {}
        await setPresence('paused');
    }
}

const handlerFunction = async (ctx) => {
    const { args } = ctx;
    await processAI({ ...ctx, promptText: Array.isArray(args) ? args.join(' ') : '' });
};
export default {
    name: 'ai',
    command: ['ai'],
    aliases: ['ai'],
    execute: handlerFunction,
    run: handlerFunction
};
