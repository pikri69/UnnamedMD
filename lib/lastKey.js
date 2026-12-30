const MAX_LAST_KEY_ENTRIES = 2000;
const _lastKey = new Map();
const _listeners = new WeakMap();

function setBounded(key, val) {
    if (_lastKey.has(key)) _lastKey.delete(key);
    _lastKey.set(key, val);
    while (_lastKey.size > MAX_LAST_KEY_ENTRIES) {
        const oldest = _lastKey.keys().next().value;
        _lastKey.delete(oldest);
    }
}

async function resolveJid(sock, jid, alt) {
    if (!jid) return '';
    if (!jid.endsWith('@lid')) return jid;
    return alt
        || await sock.signalRepository?.lidMapping?.getPNForLID?.(jid).catch(() => null)
        || jid;
}

export async function saveLastKey(sock, msg) {
    const rawJid = msg?.key?.remoteJid;
    if (!rawJid || !msg?.key?.id || rawJid === 'status@broadcast') return;
    if (!msg.message) return;

    const mtype = Object.keys(msg.message).find(
        (k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage'
    );
    if (!mtype || mtype === 'protocolMessage' || mtype === 'reactionMessage') return;

    const chat = await resolveJid(sock, rawJid, msg.key.remoteJidAlt);
    const rawSender = msg.key.participant || rawJid;
    const sender = await resolveJid(sock, rawSender, msg.key.participantAlt);

    setBounded(chat, msg.key);
    setBounded(rawJid, msg.key);
    setBounded(`${chat}:${sender}`, msg.key);
    setBounded(`${rawJid}:${rawSender}`, msg.key);
}

export function getLastKey(jid, sender = '') {
    if (!jid) return null;
    if (sender) {
        return _lastKey.get(`${jid}:${sender}`) || null;
    }
    return _lastKey.get(jid) || null;
}

export function listLastKeys() {
    return [..._lastKey.entries()];
}

export function clearLastKeys() {
    _lastKey.clear();
}

export function attachLastKey(sock) {
    if (!sock) throw new TypeError('attachLastKey requires a valid Baileys socket');

    const prev = _listeners.get(sock);
    if (prev) {
        sock.ev.off('messages.upsert', prev.onUpsert);
        sock.ev.off('messaging-history.set', prev.onHistory);
    }

    const onUpsert = async ({ messages = [] }) => {
        for (const msg of messages) await saveLastKey(sock, msg);
    };

    const onHistory = async ({ messages = [] }) => {
        for (const msg of messages) await saveLastKey(sock, msg);
    };

    sock.ev.on('messages.upsert', onUpsert);
    sock.ev.on('messaging-history.set', onHistory);
    _listeners.set(sock, { onUpsert, onHistory });

    sock.getLastKey = getLastKey;
    sock.listLastKeys = listLastKeys;
    sock.clearLastKeys = clearLastKeys;
}

export default {
    saveLastKey,
    getLastKey,
    listLastKeys,
    clearLastKeys,
    attachLastKey,
};
