const _lastKey = new Map();
const _listeners = new WeakMap();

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

    _lastKey.set(chat, msg.key);
    _lastKey.set(rawJid, msg.key);
    _lastKey.set(`${chat}:${sender}`, msg.key);
    _lastKey.set(`${rawJid}:${rawSender}`, msg.key);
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
