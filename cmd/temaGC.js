import crypto from 'crypto';
import sharp from 'sharp';
import { proto } from '@whiskeysockets/baileys';

const PRESETS = {
    pink: 'ff69b4',
    biru: '1e90ff',
    biru_muda: '87ceeb',
    ungu: '9b59b6',
    hitam: '121212',
    hijau: '2ecc71',
    merah: 'e74c3c',
    kuning: 'f1c40f',
    oren: 'e67e22',
    putih: 'f5f6fa',
    abu: '808080',
    coklat: '8b5a2b',
    tosca: '40e0d0'
};

const SCHEMES = {
    default: 'Default',
    'whatsapp-green': 'WhatsApp-Green',
    'pearl-indigo': 'Pearl-Indigo',
    'tyrian-purple': 'Tyrian-Purple',
    'sunset-orange': 'Sunset-Orange',
    'merino-teal': 'Merino-Teal',
    'royal-blue': 'Royal-Blue',
    'dark-cerulean': 'Dark-Cerulean',
    'charcoal-green': 'Charcoal-Green',
    'persian-plum': 'Persian-Plum',
    'dune-mono': 'Dune-Mono',
    'default-blue': 'Default-Blue',
    'default-mono': 'Default-Mono',
    'sky-blue': 'Sky-Blue',
    brown: 'Brown',
    cream: 'Cream',
    emerald: 'Emerald',
    lemon: 'Lemon',
    lime: 'Lime',
    pink: 'Pink',
    red: 'Red',
    'sunrise-orange': 'Sunrise-Orange',
    'warm-yellow': 'Warm-Yellow',
    'whatsapp-green-tonal': 'WhatsApp-Green@Tonal',
    'pearl-indigo-tonal': 'Pearl-Indigo@Tonal',
    'pearl-indigo-minimal': 'Pearl-Indigo@Minimal',
    'tyrian-purple-tonal': 'Tyrian-Purple@Tonal',
    'sunset-orange-tonal': 'Sunset-Orange@Tonal',
    'merino-teal-tonal': 'Merino-Teal@Tonal',
    'royal-blue-tonal': 'Royal-Blue@Tonal',
    'dark-cerulean-tonal': 'Dark-Cerulean@Tonal',
    'charcoal-green-tonal': 'Charcoal-Green@Tonal',
    'persian-plum-tonal': 'Persian-Plum@Tonal',
    'dune-mono-tonal': 'Dune-Mono@Tonal',
    'default-blue-tonal': 'Default-Blue@Tonal',
    'default-blue-minimal': 'Default-Blue@Minimal',
    'default-mono-tonal': 'Default-Mono@Tonal',
    'default-mono-minimal': 'Default-Mono@Minimal',
    'sky-blue-tonal': 'Sky-Blue@Tonal',
    'sky-blue-minimal': 'Sky-Blue@Minimal',
    'brown-tonal': 'Brown@Tonal',
    'cream-tonal': 'Cream@Tonal',
    'emerald-tonal': 'Emerald@Tonal',
    'lemon-tonal': 'Lemon@Tonal',
    'lime-tonal': 'Lime@Tonal',
    'pink-tonal': 'Pink@Tonal',
    'red-tonal': 'Red@Tonal',
    'sunrise-orange-tonal': 'Sunrise-Orange@Tonal',
    'warm-yellow-tonal': 'Warm-Yellow@Tonal'
};

const ANIMS = {
    gradient: 'gradient',
    iridescent: 'iridescent',
    aurora: 'aurora',
    'lava-lamp': 'lavaLamp',
    lavalamp: 'lavaLamp'
};

const ANIM_KEYS = ['gradient', 'iridescent', 'aurora', 'lava-lamp'];
const THEME_TIMESTAMP = () => Date.now();

function parseAnim(text) {
    const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (/^(animasi|animated)$/i.test(tokens[0] || '')) tokens.shift();
    const id = ANIMS[(tokens.shift() || '').toLowerCase().replace(/[\s_]+/g, '-')];
    if (!id) return null;
    if (!tokens.length) return { id, dim: null };
    if (tokens.length > 1 || !/^\d+(\.\d+)?$/.test(tokens[0])) return null;
    return { id, dim: Number(tokens[0]) };
}

function bubbleList() {
    let list = '';
    for (const [key, id] of Object.entries(SCHEMES)) list += `◦ *${key}* : ${id}\n`;
    return list;
}

function colorList() {
    let list = '';
    for (const [name, hex] of Object.entries(PRESETS)) list += `◦ *${name}* : #${hex.toUpperCase()}\n`;
    return list;
}

function animList() {
    let list = '';
    for (const key of ANIM_KEYS) list += `◦ *${key}* : ${ANIMS[key]}\n`;
    return list;
}

function usage(prefix, command) {
    const cmd = `${prefix}${command}`;
    let capt = `乂 *T E M A  G R U P*\n\n`;
    capt += `*Warna wallpaper*\n`;
    capt += colorList();
    capt += `\n*Skema bubble*\n`;
    capt += bubbleList();
    capt += `\n*Animasi wallpaper*\n`;
    capt += animList();
    capt += `\n*Contoh*\n`;
    capt += `◦ ${cmd} pink\n`;
    capt += `◦ ${cmd} #FF69B4\n`;
    capt += `◦ ${cmd} bubble royal-blue-tonal\n`;
    capt += `◦ ${cmd} pink | royal-blue-tonal\n`;
    capt += `◦ ${cmd} animasi aurora\n`;
    capt += `◦ ${cmd} animasi lava-lamp 0.2\n`;
    capt += `◦ ${cmd} aurora | royal-blue-tonal\n`;
    capt += `◦ ${cmd} reset\n`;
    capt += `◦ Reply gambar + ${cmd}\n`;
    capt += `◦ ${cmd} https://link-gambar.jpg\n`;
    capt += `◦ ${cmd} https://link-gambar.jpg | royal-blue-tonal`;
    return capt;
}

function hexToArgb(hex) {
    return (0xff000000 | parseInt(hex, 16)) >>> 0;
}

function normalizeBubble(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    if (raw.includes('@')) return raw;
    const key = raw.toLowerCase().replace(/[\s_]+/g, '-');
    return SCHEMES[key] || null;
}

function parseThemeInput(text) {
    const q = String(text || '').trim();
    if (!q) return null;
    if (/^(reset|hapus|clear|default|bawaan)$/i.test(q)) return { clearTheme: true };
    const [bg, bubblePart] = q.split('|').map(v => v.trim());
    const lower = (bg || '').toLowerCase();
    const payload = {};
    const hex = PRESETS[lower] || (/^#?[0-9a-f]{6}$/i.test(bg || '') ? bg.replace(/^#/, '') : null);
    const anim = hex ? null : parseAnim(bg);

    if (hex) payload.hex = hex;
    else if (anim) payload.anim = anim;
    else if (bubblePart === undefined && bg && lower !== 'bubble' && !/^animasi\b/i.test(bg)) {
        const scheme = normalizeBubble(bg);
        if (scheme) payload.bubble = scheme;
    }

    if (bubblePart) payload.bubble = normalizeBubble(bubblePart);
    return payload.hex || payload.bubble || payload.anim ? payload : null;
}

function buildThemeSetting(payload) {
    if (payload.clearTheme) {
        return { settingTimestampMs: THEME_TIMESTAMP(), clearTheme: true };
    }
    const setting = { settingTimestampMs: THEME_TIMESTAMP() };
    if (payload.bubble) setting.colorSchemeId = payload.bubble;

    if (payload.hex) {
        const argb = hexToArgb(payload.hex);
        setting.wallpaper = 'solidColor';
        setting.solidColor = {
            backgroundLightArgb: argb,
            backgroundDarkArgb: argb,
            isDoodleEnabled: true
        };
    } else if (payload.anim) {
        setting.wallpaper = 'animatedWallpaper';
        setting.animatedWallpaper = { animatedWallpaperId: payload.anim.id };
        if (payload.anim.dim !== null) setting.animatedWallpaper.dimLevel = payload.anim.dim;
    } else if (payload.image) {
        setting.wallpaper = 'customImage';
        setting.customImage = { ...payload.image, dimLevel: 0 };
    }

    if (payload.bubble || payload.hex || payload.anim || payload.image) return setting;
    throw new Error('Tema tidak dikenali');
}

async function fetchUrlImage(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') || '';
    if (!/^image\//i.test(type)) throw new Error('URL bukan gambar');
    return Buffer.from(await res.arrayBuffer());
}

function encryptWallpaper(buffer) {
    const mediaKey = crypto.randomBytes(32);
    const expanded = Buffer.from(
        crypto.hkdfSync('sha256', mediaKey, Buffer.alloc(32), Buffer.from('WhatsApp Chat Wallpaper Keys'), 112)
    );
    const iv = expanded.subarray(0, 16);
    const cipherKey = expanded.subarray(16, 48);
    const macKey = expanded.subarray(48, 80);
    const cipher = crypto.createCipheriv('aes-256-cbc', cipherKey, iv);
    const enc = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const mac = crypto.createHmac('sha256', macKey).update(Buffer.concat([iv, enc])).digest().subarray(0, 10);
    const encFile = Buffer.concat([enc, mac]);

    return {
        encFile,
        mediaKey,
        fileSha256: crypto.createHash('sha256').update(buffer).digest(),
        fileEncSha256: crypto.createHash('sha256').update(encFile).digest()
    };
}

async function resolveMediaConn(sock) {
    if (typeof sock.refreshMediaConn === 'function') {
        const conn = await sock.refreshMediaConn(false);
        if (conn?.auth && conn?.hosts?.length) return conn;
    }
    const iq = await sock.query({
        tag: 'iq',
        attrs: { to: 's.whatsapp.net', type: 'set', xmlns: 'w:m' },
        content: [{ tag: 'media_conn', attrs: {} }]
    });
    const mediaConnNode = iq?.content?.find?.(c => c.tag === 'media_conn');
    if (!mediaConnNode) throw new Error('Gagal mendapatkan media_conn');
    const auth = mediaConnNode.attrs.auth;
    const hosts = (mediaConnNode.content || [])
        .filter(c => c.tag === 'host')
        .map(c => ({ hostname: c.attrs.hostname }));
    return { auth, hosts };
}

async function centerCrop(buffer) {
    try {
        return await sharp(buffer)
            .rotate()
            .resize(1080, 2340, { fit: 'cover', position: 'centre' })
            .jpeg({ quality: 92 })
            .toBuffer();
    } catch {
        return buffer;
    }
}

async function uploadWallpaper(sock, rawBuffer) {
    const buffer = await centerCrop(rawBuffer);
    const { encFile, mediaKey, fileSha256, fileEncSha256 } = encryptWallpaper(buffer);
    const mediaConn = await resolveMediaConn(sock);
    const token = fileEncSha256.toString('base64url');

    for (const entry of mediaConn.hosts) {
        const host = entry.hostname || entry;
        const url = `https://${host}/mms/chat-wallpaper-image/${encodeURIComponent(token)}?auth=${encodeURIComponent(mediaConn.auth)}&token=${encodeURIComponent(token)}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream', Origin: 'https://web.whatsapp.com' },
            body: encFile
        }).catch(() => null);

        if (!res?.ok) continue;
        const json = await res.json().catch(() => null);
        const directPath = json?.direct_path || json?.directPath;
        if (directPath) {
            return { directPath, mediaKey, fileEncSha256, fileSha256 };
        }
    }
    throw new Error('Gagal upload wallpaper ke server WhatsApp');
}

async function sendChatTheme(sock, jid, themeSetting) {
    const content = proto.Message.fromObject({
        protocolMessage: {
            type: 34,
            chatThemeSetting: themeSetting
        }
    });

    if (typeof sock.relayMessage === 'function') {
        return await sock.relayMessage(jid, content, {
            additionalAttributes: { mediatype: 'chat_theme' }
        });
    }
    return await sock.sendMessage(jid, { forward: { key: { remoteJid: jid }, message: content } });
}

function hasImageAttachment(m) {
    if (m.isImage || (m.isDocument && /^image\//i.test(m.msg?.documentMessage?.mimetype || ''))) return true;
    if (m.quoted?.isImage || (m.quoted?.isDocument && /^image\//i.test(m.quoted?.mime || ''))) return true;
    return false;
}

async function getThemeImage(m, url) {
    if (m.quoted?.isImage || (m.quoted?.isDocument && /^image\//i.test(m.quoted?.mime || ''))) {
        const buf = await m.quoted.download();
        if (buf?.length) return buf;
    }
    if (m.isImage || (m.isDocument && /^image\//i.test(m.msg?.documentMessage?.mimetype || ''))) {
        const buf = await m.download();
        if (buf?.length) return buf;
    }
    if (url) return await fetchUrlImage(url);
    return null;
}

export default {
    name: 'temagc',
    aliases: [],
    category: 'group',
    desc: 'Mengubah tema, warna wallpaper, animasi, atau bubble chat grup',
    async execute({ sock, m, from, senderNum, isOwner, prefix, command, args }) {
        if (!m.isGroup) return m.reply('Perintah ini hanya untuk grup.');

        try {
            const meta = await sock.groupMetadata(from);
            const senderAdmin = meta.participants?.some(
                p => (String(p.id || '').split('@')[0].split(':')[0] === senderNum) &&
                     (p.admin === 'admin' || p.admin === 'superadmin')
            );
            if (!senderAdmin && !isOwner) return m.reply('Khusus admin grup.');

            const text = args.join(' ');
            const raw = text.trim();
            if (/^(list|warna|daftar)$/i.test(raw)) {
                return m.reply(usage(prefix, command));
            }

            const bubbleOnly = raw.match(/^bubble\s+(.+)$/i);
            const bgPart = text.split('|')[0].trim();
            const urlSource = /^https?:\/\/\S+$/i.test(bgPart) ? bgPart : null;
            const wantsImage = !!urlSource || hasImageAttachment(m);

            let parsed = null;
            if (bubbleOnly) {
                const scheme = normalizeBubble(bubbleOnly[1]);
                if (!scheme) return m.reply(usage(prefix, command));
                parsed = { bubble: scheme };
            } else {
                parsed = parseThemeInput(text);
            }

            if (!parsed && !wantsImage) {
                return m.reply(usage(prefix, command));
            }

            let payload = parsed;
            const needImage = wantsImage && !payload?.hex && !payload?.anim;
            if (needImage) {
                const buffer = await getThemeImage(m, urlSource);
                if (!buffer?.length) return m.reply('Gambar tidak bisa dibaca.');
                await m.reply('Mengunggah wallpaper...');
                payload = { ...(payload || {}), image: await uploadWallpaper(sock, buffer) };
            }

            await sendChatTheme(sock, from, buildThemeSetting(payload));

            const parts = [];
            if (payload.hex) parts.push(`#${payload.hex.toUpperCase()}`);
            if (payload.bubble) parts.push(`bubble ${payload.bubble}`);
            if (payload.anim) parts.push(`animasi ${payload.anim.id}`);
            if (payload.image) parts.push('wallpaper gambar');
            if (payload.clearTheme) parts.push('tema bawaan');

            await m.reply(`Tema grup diubah: ${parts.join(' + ') || 'ok'}`);
        } catch (err) {
            await m.reply(`Gagal mengubah tema: ${err?.message || err}`);
        }
    }
};

