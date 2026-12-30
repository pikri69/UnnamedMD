import 'dotenv/config';
import {
    makeWASocket,
    DisconnectReason,
    downloadContentFromMessage,
    Browsers,
    generateWAMessageFromContent,
    prepareWAMessageMedia,
    proto,
    generateMessageIDV2,
    fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';

import pino from 'pino';
import qrcode from 'qrcode-terminal';
import os from 'node:os';
import fs from 'node:fs';
import fsP from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import axios from 'axios';
import sharp from 'sharp';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const baileys = require('@whiskeysockets/baileys/package.json');

import _libIndex from './lib/index.js';
const { AIRich, attachAlbum, makeHumanizer, Button, ButtonV2, Carousel, Toolkit, sticker, addExif, StickerTypes } = _libIndex;

import _autoReload from './lib/autoReload.js';
const { loadCommands, watchCommands } = _autoReload;

import { attachLastKey } from './lib/lastKey.js';
import { useSqliteAuthState } from './lib/sqliteAuth.js';

const env = (key, fallback = '') => {
    const v = process.env[key];
    return v != null && String(v).trim() !== '' ? String(v).trim() : fallback;
};
const envBool = (key, fallback = false) => {
    const v = env(key).toLowerCase();
    if (!v) return fallback;
    return ['true', '1', 'yes', 'on'].includes(v);
};
const envNum = (key, fallback = 0) => {
    const n = Number(env(key));
    return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DATA_DIR      = path.resolve(__dirname, env('DATA_DIR', 'data'));
const LOGS_DIR      = path.resolve(__dirname, env('LOGS_DIR', 'logs'));
const TMP_DIR       = path.resolve(__dirname, env('TMP_DIR', 'tmp'));
const AUTH_DB       = path.resolve(__dirname, env('AUTH_DB', 'auth/auth.db'));
const STATS_PATH    = path.join(DATA_DIR, 'commandHits.json');
const CONTACTS_PATH = path.join(DATA_DIR, 'contacts.json');

const READ_MORE    = String.fromCharCode(8206).repeat(4000);
const OWNER_NAME   = env('OWNER_NAME', 'Unnamed');
const BOT_NAME     = env('BOT_NAME', 'UnnamedMD');
const BROWSER_TYPE = env('BROWSER_TYPE', 'system').toLowerCase();
const BROWSER_NAME = env('BROWSER_NAME', 'Chrome');

const HUMANIZE_CONFIG = {
    enabled: envBool('HUMANIZE_ENABLED', true),
    minDelay: envNum('HUMANIZE_MIN_DELAY', 800),
    maxDelay: envNum('HUMANIZE_MAX_DELAY', 2300),
    typing: envBool('HUMANIZE_TYPING', true),
    perCharMs: envNum('HUMANIZE_PER_CHAR_MS', 0),
    maxTotal: envNum('HUMANIZE_MAX_TOTAL', 8000),
};

const STICKER_PACKNAME = process.env.STICKER_PACKNAME ?? 'UnnamedMD';
const STICKER_AUTHOR   = process.env.STICKER_AUTHOR ?? 'Bot';

const USE_PAIRING_CODE = envBool('USE_PAIRING_CODE', true);
const PHONE_NUMBER     = env('PHONE_NUMBER', '');
const EVAL_ENABLED     = envBool('EVAL_ENABLED', false);
const MAX_MSG_AGE_SEC  = envNum('MAX_MSG_AGE_SEC', 120);

let totalHits = 0;

let commandHits = {};
let commandHitsMonth = null;

const cooldowns = new Map();
const commands = new Map();
const contactMap = new Map();
let contactsSaveTimer = null;
let statsSaveTimer = null;

const normalizeJid = (jid) => {
    if (!jid || typeof jid !== 'string' || !jid.includes('@')) return '';
    const [userPart, server] = jid.split('@');
    const cleanUser = userPart.split(':')[0];
    return cleanUser && server ? `${cleanUser}@${server}` : '';
};

function saveContactsNow() {
    if (contactsSaveTimer) {
        clearTimeout(contactsSaveTimer);
        contactsSaveTimer = null;
    }
    try {
        fs.writeFileSync(CONTACTS_PATH, JSON.stringify(Object.fromEntries(contactMap), null, 2));
    } catch (e) {
        console.error('[CONTACTS SAVE]', e.message);
    }
}

function saveContacts() {
    if (contactsSaveTimer) return;
    contactsSaveTimer = setTimeout(saveContactsNow, 1500);
}

function loadContacts() {
    try {
        const raw = fs.readFileSync(CONTACTS_PATH, 'utf8');
        const data = JSON.parse(raw);
        if (data && typeof data === 'object') {
            for (const [k, v] of Object.entries(data)) {
                if (v && typeof v === 'object') contactMap.set(k, v);
            }
        }
    } catch {}
}

function upsertContact(jid, { name, notify } = {}) {
    const clean = normalizeJid(jid);
    if (!clean || clean.endsWith('@g.us') || clean === 'status@broadcast') return;
    const prev = contactMap.get(clean) || {};
    const next = {
        name: (name && String(name).trim()) || prev.name || '',
        notify: (notify && String(notify).trim()) || prev.notify || ''
    };
    if (!next.name && !next.notify) return;
    if (prev.name === next.name && prev.notify === next.notify) return;
    contactMap.set(clean, next);
    saveContacts();
}

const OWNERS_FROM_ENV = env('OWNER_NUMBERS')
    .split(',')
    .map(s => s.trim().replace(/[^0-9]/g, ''))
    .filter(Boolean);

const PREFIXES_FROM_ENV = env('PREFIXES')
    ? env('PREFIXES').split(',').map(s => s.trim()).filter(Boolean)
    : [env('DEFAULT_PREFIX', '.')];

const DISABLED_CMDS_FROM_ENV = env('DISABLED_CMDS')
    ? env('DISABLED_CMDS').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    : [];

const defaultConfig = {
    mode: env('DEFAULT_MODE', 'self'),
    cooldown: envNum('COOLDOWN_MS', 1000),
    owners: OWNERS_FROM_ENV.length ? OWNERS_FROM_ENV : [''],
    prefixes: PREFIXES_FROM_ENV.length ? PREFIXES_FROM_ENV : ['.'],
    noPrefix: envBool('NO_PREFIX', false),
    disabledCmds: DISABLED_CMDS_FROM_ENV
};

let config = { ...defaultConfig };
let { mode, cooldown: COOLDOWN_TIME_MS, owners: OWNERS } = config;
const botStartTime = Date.now();
let sockInstance = null;
let cachedPairingNumber = '';
let isStarting = false;
let reconnectTimer = null;

const monthKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

function saveCommandHitsNow() {
    if (statsSaveTimer) {
        clearTimeout(statsSaveTimer);
        statsSaveTimer = null;
    }
    try {
        fs.writeFileSync(STATS_PATH, JSON.stringify({
            month: commandHitsMonth || monthKey(),
            hits: commandHits
        }, null, 2));
    } catch (e) {
        console.error('[STATS SAVE]', e.message);
    }
}

function saveCommandHits() {
    if (statsSaveTimer) return;
    statsSaveTimer = setTimeout(saveCommandHitsNow, 1500);
}

function loadCommandHits() {
    const cur = monthKey();
    try {
        const raw = fs.readFileSync(STATS_PATH, 'utf8');
        const data = JSON.parse(raw);
        if (data?.month === cur && data?.hits && typeof data.hits === 'object') {
            commandHits = data.hits;
            commandHitsMonth = cur;
            console.log(`[STATS] Loaded ${Object.keys(commandHits).length} command hits (${cur})`);
        } else {
            commandHits = {};
            commandHitsMonth = cur;
            saveCommandHits();
            console.log(`[STATS] Bulan baru (${cur}), hitung ulang dari 0`);
        }
    } catch (e) {
        if (e.code !== 'ENOENT') console.error('[STATS LOAD]', e.message);
        commandHits = {};
        commandHitsMonth = cur;
        saveCommandHits();
    }
}

function checkMonthlyReset() {
    const cur = monthKey();
    if (commandHitsMonth && cur !== commandHitsMonth) {
        commandHits = {};
        commandHitsMonth = cur;
        saveCommandHits();
        console.log(`[STATS] commandHits di-reset untuk bulan ${cur}`);
    }
}

if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });

setInterval(async () => {
    try {
        const files = await fsP.readdir(TMP_DIR);
        const now = Date.now();
        for (const file of files) {
            const fp = path.join(TMP_DIR, file);
            const stat = await fsP.stat(fp);
            if (now - stat.mtimeMs > 300000) await fsP.rm(fp, { recursive: true, force: true }).catch(() => {});
        }
    } catch {}
}, 600000).unref();

setInterval(() => {
    const now = Date.now();
    for (const [k, ts] of cooldowns.entries()) if (now - ts > Math.max(COOLDOWN_TIME_MS * 10, 10000)) cooldowns.delete(k);
}, 10000).unref();

async function getConfig() {
    return { ...config };
}

async function saveConfig(data) {
    config = { ...config, ...data };
    if (config.mode) mode = config.mode;
    if (typeof config.cooldown === 'number') COOLDOWN_TIME_MS = config.cooldown;
    if (Array.isArray(config.owners)) OWNERS = config.owners;
}

const question = (text) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((res) => rl.question(text, (s) => { rl.close(); res(s); }));
};

const parsePhoneNumber = (p) => p ? p.replace(/[^0-9]/g, '').replace(/^0/, '62') : '';

function unwrapMessage(msg) {
    if (!msg || typeof msg !== 'object') return null;
    if (msg.interactiveMessage?.header?.imageMessage) return { imageMessage: msg.interactiveMessage.header.imageMessage };
    if (msg.interactiveMessage?.header?.videoMessage) return { videoMessage: msg.interactiveMessage.header.videoMessage };
    const u = msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message || msg.viewOnceMessageV2Extension?.message ||
              msg.ephemeralMessage?.message || msg.disappearingMessage?.message || msg.editedMessage?.message;
    return u ? unwrapMessage(u) : msg;
}

async function downloadMedia(content, type) {
    if (!content) return null;
    try {
        const stream = await downloadContentFromMessage(content, type);
        let buffer = Buffer.alloc(0);
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
        return buffer;
    } catch { return null; }
}

async function resolveSenderJid(sock, rawJid, altJid) {
    if (altJid && altJid.endsWith('@s.whatsapp.net')) {
        return normalizeJid(altJid) || altJid;
    }
    const clean = normalizeJid(rawJid) || rawJid || '';
    if (clean.endsWith('@lid')) {
        try {
            const pn = await sock.signalRepository?.lidMapping?.getPNForLID(clean);
            if (pn) return normalizeJid(pn) || pn;
        } catch {}
    }
    return clean;
}

async function serializeMessage(sock, m) {
    if (!m) return m;
    m.id = m.key?.id;
    m.chat = m.key?.remoteJid;
    m.isGroup = m.chat?.endsWith('@g.us') || false;
    m.fromMe = !!m.key?.fromMe;
    const rawSender = m.fromMe
        ? (sock.user?.id?.split(':')[0] + '@s.whatsapp.net')
        : (m.key?.participant || m.chat);
    const altSender = m.fromMe
        ? ''
        : (m.isGroup ? m.key?.participantAlt : m.key?.remoteJidAlt);
    m.rawSender = rawSender;
    m.sender = await resolveSenderJid(sock, rawSender, altSender);
    m.senderNum = m.sender?.split('@')[0]?.split(':')[0] || '';
    const rawPush = m.pushName || m.notify || '';
    m.rawPushName = rawPush;
    m.pushName = rawPush || 'User';

    const msg = unwrapMessage(m.message);
    m.msg = msg;

    if (msg) {
        const type = Object.keys(msg)[0];
        m.type = type;
        m.body = (msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption ||
                  msg.videoMessage?.caption || msg.documentMessage?.caption || msg.audioMessage?.caption || '').trim();

        const ctx = msg[type]?.contextInfo || msg.contextInfo;
        m.mentionedJid = ctx?.mentionedJid || [];

        if (ctx?.quotedMessage) {
            const qMsg = unwrapMessage(ctx.quotedMessage);
            const qType = Object.keys(qMsg || {})[0] || '';
            const qContent = qMsg ? qMsg[qType] : null;
            const qSender = ctx.participant || (!m.isGroup && m.chat ? m.chat : undefined);
            m.quoted = {
                id: ctx.stanzaId,
                sender: qSender,
                senderNum: qSender?.split('@')[0]?.split(':')[0] || '',
                fromMe: !!(qSender && (
                    qSender === m.sender ||
                    (sock.user?.id && qSender.split(':')[0] === sock.user.id.split(':')[0]) ||
                    (sock.user?.lid && qSender.split(':')[0] === sock.user.lid.split(':')[0])
                )),
                type: qType, msg: qContent, message: qMsg,
                body: (qMsg?.conversation || qMsg?.extendedTextMessage?.text || qContent?.caption || qContent?.text || '').trim(),
                mime: qContent?.mimetype || '',
                isImage: qType === 'imageMessage', isVideo: qType === 'videoMessage',
                isSticker: qType === 'stickerMessage', isAudio: qType === 'audioMessage', isDocument: qType === 'documentMessage',
                download: async () => qType ? downloadMedia(qContent, qType.replace('Message', '')) : null
            };
        } else m.quoted = null;

        m.isImage = type === 'imageMessage';
        m.isVideo = type === 'videoMessage';
        m.isSticker = type === 'stickerMessage';
        m.isAudio = type === 'audioMessage';
        m.isDocument = type === 'documentMessage';
        m.isMedia = !!(m.isImage || m.isVideo || m.isSticker || m.isAudio || m.isDocument);
        m.download = async () => m.type ? downloadMedia(msg[m.type], m.type.replace('Message', '')) : null;
    }

    m.reply = (text, options = {}) => sock.sendMessage(m.chat, typeof text === 'string' ? { text } : text, { quoted: m, ...options });
    m.react = (emoji) => sock.sendMessage(m.chat, { react: { text: emoji, key: m.key } });
    return m;
}

const runtime = (sec) => {
    sec = Number(sec);
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600),
          m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    return `${d ? d + 'd ' : ''}${h ? h + 'h ' : ''}${m ? m + 'm ' : ''}${s}s`;
};

const formatMB = (bytes) => (bytes / 1024 / 1024).toFixed(2) + ' MB';
const formatMb = formatMB;

function getCtxInfo(quoted) {
    return quoted?.key ? {
        stanzaId: quoted.key.id,
        participant: quoted.key.participant || quoted.key.remoteJid,
        quotedMessage: quoted.message
    } : undefined;
}

async function getMediaHeader(sock, mediaObj, title = '', subtitle = '') {
    const isImage = !!mediaObj?.image, isVideo = !!mediaObj?.video;
    if (!isImage && !isVideo) return { title, subtitle, hasMediaAttachment: false };
    const payload = isImage
        ? { image: typeof mediaObj.image === 'string' ? { url: mediaObj.image } : mediaObj.image }
        : { video: typeof mediaObj.video === 'string' ? { url: mediaObj.video } : mediaObj.video };
    const prep = await prepareWAMessageMedia(payload, { upload: sock.waUploadToServer });
    const mKey = isImage ? 'imageMessage' : 'videoMessage';
    return { title, subtitle, hasMediaAttachment: true, [mKey]: prep[mKey] };
}

process.on('uncaughtException', (err) => console.error('[Uncaught]', err?.message || err));
process.on('unhandledRejection', (r) => console.error('[Unhandled]', r));

const exitApp = (sig) => {
    console.log(`\n[INFO] Sinyal ${sig} diterima. Keluar...`);
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    try { saveCommandHitsNow(); } catch {}
    try { saveContactsNow(); } catch {}
    if (sockInstance) { try { sockInstance.ev.removeAllListeners(); sockInstance.ws?.close(); } catch {} }
    setTimeout(() => process.exit(0), 50);
};
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(sig => process.on(sig, () => exitApp(sig)));

function scheduleReconnect(delayMs = 5000) {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startBot();
    }, delayMs);
}

async function startBot() {
    if (isStarting) return;
    isStarting = true;
    try {
        if (sockInstance) {
            try { sockInstance.ev.removeAllListeners(); sockInstance.ws?.close(); } catch {}
            sockInstance = null;
            if (global.gc) global.gc();
        }

        const { state, saveCreds } = await useSqliteAuthState(AUTH_DB);

        let pairingNum = '';
        let pairingRequested = false;
        if (USE_PAIRING_CODE && !state.creds.registered) {
            const rawNum = PHONE_NUMBER.trim() || cachedPairingNumber || await question('Masukkan nomor WhatsApp Bot (contoh: 6281234567890): ');
            pairingNum = parsePhoneNumber(rawNum);
            if (pairingNum) cachedPairingNumber = pairingNum;
        }

        const platformMap = {
            ubuntu:  (name) => Browsers.ubuntu(name),
            macos:   (name) => Browsers.macOS(name),
            windows: (name) => Browsers.windows(name),
            baileys: (name) => Browsers.baileys(name),
            system:  (name) => Browsers.ubuntu(name),
        };

        const chosenBrowser = (platformMap[BROWSER_TYPE] || Browsers.ubuntu)(BROWSER_NAME);

        const { version } = await fetchLatestBaileysVersion();

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            logger: pino({ level: envBool('BAILEYS_LOG', true) ? env('LOG_LEVEL', 'warn') : 'silent' }),
            browser: chosenBrowser,
            syncFullHistory: false,
            shouldSyncHistoryMessage: () => false,
            markOnlineOnConnect: false,
            keepAliveIntervalMs: 25000,
            connectTimeoutMs: 60000,
            retryRequestDelayMs: 2000,
            getMessage: async () => undefined
        });

        attachLastKey(sock);
        attachAlbum(sock);

        sock.sendButton = async (jid, options = {}, quoted = null) => {
            const { title = '', body = '', footer = '', buttons = [], image = null } = options;
            const btn = new Button(sock);
            if (title) btn.setTitle(title);
            if (body) btn.setBody(body);
            if (footer) btn.setFooter(footer);
            if (image) btn.setImage(image);
            if (quoted) btn.setContextInfo(getCtxInfo(quoted) || {});
            for (const b of buttons) {
                const type = b.type || 'reply';
                const txt = b.displayText || b.text || '';
                if (type === 'reply') btn.addReply(txt, b.id || b.value || '');
                else if (type === 'url') btn.addUrl(txt, b.url || '');
                else if (type === 'copy') btn.addCopy(txt, b.code || b.copy || '');
                else if (type === 'call') btn.addCall(txt, b.phone || b.number || b.id || '');
                else if (type === 'list' || type === 'single_select')
                    btn.addSelection(b.title || 'Pilih Opsi', { sections: b.sections || [] });
            }
            return btn.send(jid);
        };

        sock.sendCarousel = async (jid, options = {}, quoted = null) => {
            const { body = '', footer = '', cards = [] } = options;
            const car = new Carousel(sock);
            if (body) car.setBody(body);
            if (footer) car.setFooter(footer);
            if (quoted) car.setContextInfo(getCtxInfo(quoted) || {});
            for (const [i, card] of cards.entries()) {
                const img = card.image || `https://picsum.photos/800/400?random=${i + 1}`;
                const formattedButtons = (card.buttons || []).map(b => ({
                    name: b.type === 'url' ? 'cta_url' : 'quick_reply',
                    buttonParamsJson: JSON.stringify(b.type === 'url'
                        ? { display_text: b.text || '', url: b.url || '' }
                        : { display_text: b.text || '', id: b.id || '' })
                }));
                car.addCard({
                    header: await getMediaHeader(sock, { image: img }, card.title || '', card.subtitle || ''),
                    body: { text: card.body || '' },
                    footer: { text: card.footer || '' },
                    nativeFlowMessage: { buttons: formattedButtons }
                });
            }
            return car.send(jid);
        };

        sock.sendButtonV2 = async (jid, options = {}, quoted = null) => {
            const { title = '', subtitle = '', body = '', footer = '', buttons = [], image = null } = options;
            const btn2 = new ButtonV2(sock);
            if (title) btn2.setTitle(title);
            if (subtitle) btn2.setSubtitle(subtitle);
            if (body) btn2.setBody(body);
            if (footer) btn2.setFooter(footer);
            if (image) btn2.setThumbnail(image);
            if (quoted) btn2.setContextInfo(getCtxInfo(quoted) || {});
            buttons.forEach((b, i) => btn2.addButton(b.text || b.displayText || '', b.id || `btn_${i}`));
            return btn2.send(jid);
        };

        const STICKER_OPT_DEFAULTS = {
            categories: [''],
            quality: 75,
            background: '#00000000',
            extra: {},
            fps: 12,
            maxDuration: 8,
            forceFfmpeg: false,
            trimLastFrame: false,
            maxFrameDelayMs: null
        };

        const origSend = sock.sendMessage.bind(sock);
        sock.sendMessage = async (jid, content, options = {}) => {
            if (content && typeof content === 'object' && content.sticker && !content.skipStickerOverride) {
                const rawInput = (typeof content.sticker === 'object' && !Buffer.isBuffer(content.sticker) && content.sticker.url)
                    ? content.sticker.url
                    : content.sticker;

                const stickerOpts = {
                    packname: content.packname ?? options.packname ?? STICKER_PACKNAME,
                    author: content.author ?? options.author ?? STICKER_AUTHOR,
                    type: content.stickerType ?? options.stickerType ?? 'full',
                };
                for (const [k, def] of Object.entries(STICKER_OPT_DEFAULTS)) {
                    stickerOpts[k] = content[k] ?? options[k] ?? def;
                }

                const stickerBuf = await sticker(rawInput, stickerOpts);
                const cleanContent = { ...content, sticker: stickerBuf };
                for (const k of ['packname', 'author', 'stickerType', 'skipStickerOverride', ...Object.keys(STICKER_OPT_DEFAULTS)]) {
                    delete cleanContent[k];
                }

                return origSend(jid, cleanContent, options);
            }
            return origSend(jid, content, options);
        };

        makeHumanizer(sock, HUMANIZE_CONFIG);

        sockInstance = sock;

        sock.ev.on('creds.update', saveCreds);

        const handleContacts = (contacts) => {
            for (const c of contacts) {
                const info = { name: c.name || '', notify: c.notify || c.verifiedName || '' };
                if (c.id) upsertContact(c.id, info);
                if (c.lid) upsertContact(c.lid, info);
                if (c.phoneNumber) upsertContact(c.phoneNumber, info);
            }
        };
        sock.ev.on('contacts.upsert', handleContacts);
        sock.ev.on('contacts.update', handleContacts);

        const handleChats = (chats) => {
            for (const c of chats) {
                if (c.id && !c.id.endsWith('@g.us') && c.name) {
                    upsertContact(c.id, { name: c.name });
                }
            }
        };
        sock.ev.on('chats.upsert', handleChats);
        sock.ev.on('chats.update', handleChats);

        sock.ev.on('messaging-history.set', ({ contacts, chats }) => {
            if (Array.isArray(contacts)) handleContacts(contacts);
            if (Array.isArray(chats)) handleChats(chats);
        });

        sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
            if (connection === 'connecting') {
                return;
            }
            if (qr) {
                if (USE_PAIRING_CODE && pairingNum && !sock.authState.creds.registered && !pairingRequested) {
                    pairingRequested = true;
                    try {
                        const code = await sock.requestPairingCode(pairingNum);
                        console.log(`\n[KODE PAIRING] ${code}\nBuka WhatsApp -> Perangkat Tertaut -> Tautkan dengan nomor telepon.\n`);
                    } catch (err) {
                        pairingRequested = false;
                        console.error('[PAIRING ERROR]', err?.message || err);
                    }
                } else if (!USE_PAIRING_CODE) {
                    console.log('\n=== SCAN QR CODE ===');
                    qrcode.generate(qr, { small: true });
                }
            }
            if (connection === 'open') {
                cachedPairingNumber = '';
                const waProfileName = sock.user?.name || sock.user?.verifiedName;
                if (waProfileName) {
                    if (sock.user?.id) upsertContact(sock.user.id, { notify: waProfileName });
                    if (sock.user?.lid) upsertContact(sock.user.lid, { notify: waProfileName });
                }
                console.log(`[OK] Bot tersambung sebagai ${sock.user.id.split(':')[0]} (mode: ${mode})`);
            }
            if (connection === 'close') {
                const reason = lastDisconnect?.error?.output?.statusCode;
                console.log(`[DISCONNECT] Code: ${reason} | ${lastDisconnect?.error?.message || ''}`);


                if (reason === DisconnectReason.connectionReplaced) {
                    console.log('❌ Sesi digantikan oleh perangkat lain. Bot berhenti.');
                    return;
                }

                if (reason === DisconnectReason.loggedOut) {
                    console.log('❌ Perangkat dikeluarkan. Sesi berhenti.');
                    return;
                }

                console.log('Reconnect dalam 5 detik...');
                scheduleReconnect(5000);
            }
        });

        sock.ev.on('messages.upsert', async ({ messages, type }) => {
            if (!Array.isArray(messages)) return;
            for (let rawMsg of messages) {
                try {
                    let m = rawMsg;
                    const from = m?.key?.remoteJid;
                    if (!m?.message || !from) continue;

                    checkMonthlyReset();
                    m = await serializeMessage(sock, m);
                    const sender = m.sender;
                    const senderNum = m.senderNum;
                    if (m.rawPushName) {
                        if (m.fromMe) {
                            if (sender) upsertContact(sender, { notify: m.rawPushName });
                            if (m.key?.participant) upsertContact(m.key.participant, { notify: m.rawPushName });
                            if (sock.user?.lid) upsertContact(sock.user.lid, { notify: m.rawPushName });
                        } else {
                            if (sender) upsertContact(sender, { notify: m.rawPushName });
                            if (m.key?.participant) upsertContact(m.key.participant, { notify: m.rawPushName });
                            if (m.key?.participantAlt) upsertContact(m.key.participantAlt, { notify: m.rawPushName });
                            if (m.key?.remoteJidAlt) upsertContact(m.key.remoteJidAlt, { notify: m.rawPushName });
                            if (!m.isGroup) upsertContact(from, { notify: m.rawPushName });
                        }
                    }
                    const isOwner = m.key.fromMe || OWNERS.some(t => {
                        const tNum = t.split('@')[0].split(':')[0];
                        return sender === t || (senderNum && senderNum === tNum);
                    });

                    m.ai = new AIRich(sock);
                    const msg = m.msg;
                    if (!msg) continue;

                    let selectedButtonId = msg.buttonsResponseMessage?.selectedButtonId ||
                        msg.templateButtonReplyMessage?.selectedId || '';
                    if (!selectedButtonId && msg.interactiveResponseMessage) {
                        try {
                            const params = JSON.parse(msg.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || '{}');
                            selectedButtonId = params.id || params.row_id || '';
                        } catch {}
                    }

                    const body = (m.body || selectedButtonId || '').trim();
                    if (!body) continue;

                    const msgTs = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0);
                    if (MAX_MSG_AGE_SEC > 0 && msgTs > 0) {
                        const msgAgeSec = Math.floor(Date.now() / 1000) - msgTs;
                        if (msgAgeSec > MAX_MSG_AGE_SEC) continue;
                    }

                    if (EVAL_ENABLED && body.startsWith('>')) {
                        if (!isOwner) continue;
                        const code = body.slice(1).trim();
                        if (!code) continue;
                        const logs = [];
                        const inspect = (await import('node:util')).inspect;
                        const savedC = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
                        const cap = (...a) => logs.push(a.map(x => typeof x === 'string' ? x : inspect(x, { depth: 2, breakLength: 100 })).join(' '));
                        Object.assign(console, { log: cap, error: cap, warn: cap, info: cap, debug: cap });
                        const store = global.__evalStore || (global.__evalStore = {});
                        const set   = (k, v) => (store[k] = v);
                        const get   = (k)    => store[k];
                        const del   = (k)    => delete store[k];
                        const list  = ()     => Object.keys(store).filter(k => !['set','get','del','list','clear'].includes(k) && !k.startsWith('__'));
                        const clear = ()     => { for (const k of Object.keys(store)) if (!['set','get','del','list','clear'].includes(k) && !k.startsWith('__')) delete store[k]; };
                        let res, err;
                        try {
                            const conn = sock;
                            const settings = config;
                            const saveSettings = saveConfig;
                            const setMode = (n) => { mode = n; config.mode = n; saveConfig(config); };
                            try { res = await eval(`(async () => (${code}))()`); }
                            catch (_e1) { res = await eval(`(async () => { ${code} })()`); }
                        } catch (e) { err = e; }
                        finally { Object.assign(console, savedC); }
                        let out = '';
                        if (logs.length) out += logs.join('\n') + '\n';
                        if (err) { out += String(err.stack || err.message || err); }
                        else if (res !== undefined && res !== null) {
                            out += typeof res === 'string' ? res : inspect(res, { depth: 3, colors: false, breakLength: 80, maxArrayLength: 50, maxStringLength: 1000 });
                        }
                        out = out.trim();
                        if (!out) continue;
                        await sock.sendMessage(m.chat, { text: out.slice(0, 3500) }, { quoted: m }).catch(() => {});
                        continue;
                    }

                    if (mode === 'self' && !isOwner) continue;
                    const prefixes = config.prefixes || ['.'];
                    const matchedPrefix = prefixes.find(p => body.startsWith(p));
                    let prefix = '', commandText = '';
                    if (matchedPrefix) { prefix = matchedPrefix; commandText = body.slice(prefix.length).trim(); }
                    else if (config.noPrefix) { commandText = body; }
                    else continue;
                    if (!commandText) continue;
                    const [command, ...args] = commandText.split(/\s+/);
                    const cmdName = command.toLowerCase();
                    if ((config.disabledCmds || []).includes(cmdName)) continue;
                    const cmd = commands.get(cmdName);
                    if (!cmd) continue;
                    const now = Date.now();
                    if (now - (cooldowns.get(sender) || 0) < COOLDOWN_TIME_MS) continue;
                    cooldowns.set(sender, now);
                    totalHits++;
                    commandHits[cmdName] = (commandHits[cmdName] || 0) + 1;
                    saveCommandHits();
                    console.log(`[CMD] ${prefix}${cmdName} dari ${senderNum} (mode: ${mode})`);
                    try {
                        await cmd.execute({
                            sock, m, from, sender, senderNum, isOwner, body, prefix, command: cmdName, args,
                            totalHits, commandHits, botStartTime, mode, settings: config, saveSettings: saveConfig, sleep,
                            unwrapMessage, runtime, formatMB, formatMb,
                            axios, downloadContentFromMessage, baileysPkg: baileys, baileys, os, fs, sharp,
                            sticker, addExif, StickerTypes, contactMap,
                            OWNER_NAME, BOT_NAME, READ_MORE, BROWSER_TYPE, AIRich, Button, ButtonV2, Carousel, Toolkit,
                            setMode: (n) => { mode = n; config.mode = n; saveConfig(config); }
                        });
                    } catch (err) { console.error('[EXECUTE ERROR]', err); }
                } catch (err) { console.error('[MESSAGE ERROR]', err); }
            }
        });

    } catch (err) {
        console.error('[STARTBOT ERROR]', err);
        scheduleReconnect(5000);
    } finally {
        isStarting = false;
    }
}

(async () => {
    loadCommandHits();
    loadContacts();
    config = await getConfig();
    ({ mode = 'public', cooldown: COOLDOWN_TIME_MS = 1000, owners: OWNERS = [] } = config);
    console.log('Starting bot...');
    const cmdLoadPromise = loadCommands(commands, getConfig).then(() => {
        watchCommands(commands, getConfig);
    });
    startBot();
    await cmdLoadPromise;
})();
