import crypto from 'node:crypto';
import {
    WAProto,
    delay,
    downloadMediaMessage,
    generateWAMessage,
    generateWAMessageFromContent,
    getContentType,
    isJidNewsletter,
    jidNormalizedUser,
    normalizeMessageContent,
} from '@whiskeysockets/baileys';

const MEDIA_ALBUM_TYPE = WAProto?.MessageAssociation?.AssociationType?.MEDIA_ALBUM ?? 1;

function getSelfJid(sock) {
    return jidNormalizedUser(sock?.authState?.creds?.me?.id || sock?.user?.id || '');
}

/**
 * Checks whether an incoming WAMessage is an album parent (`albumMessage`).
 */
export function isAlbumMessage(msg) {
    const content = normalizeMessageContent(msg?.message);
    return getContentType(content) === 'albumMessage' && !!content?.albumMessage;
}

/**
 * Extracts album association metadata if a media message belongs to an album.
 * Returns `{ associationType, parentKey, parentId }` or `null`.
 */
export function getAlbumAssociation(msg) {
    const rawAssoc = msg?.message?.messageContextInfo?.messageAssociation;
    if (!rawAssoc || rawAssoc.associationType !== MEDIA_ALBUM_TYPE || !rawAssoc.parentMessageKey?.id) {
        return null;
    }
    return {
        associationType: rawAssoc.associationType,
        parentKey: rawAssoc.parentMessageKey,
        parentId: rawAssoc.parentMessageKey.id,
    };
}

function extractContextInfo(input) {
    if (!input || typeof input !== 'object') return null;
    if (input.stanzaId) return input;
    if (input.contextInfo?.stanzaId) return input.contextInfo;
    if (input.quoted?.key?.id) return { stanzaId: input.quoted.key.id, quotedMessage: input.quoted.message };
    const content = normalizeMessageContent(input.message);
    if (!content) return null;
    const type = getContentType(content);
    return type ? content[type]?.contextInfo || null : null;
}

/**
 * In-memory bounded store for tracking incoming `albumMessage` parents and their
 * associated `MEDIA_ALBUM` child media messages.
 */
export function createAlbumStore({ maxAlbums = 200, ttlMs = 60 * 60 * 1000 } = {}) {
    const albums = new Map();
    const childToParent = new Map();

    function prune() {
        const now = Date.now();
        for (const [id, entry] of albums) {
            if (now - entry.createdAt > ttlMs) {
                for (const m of entry.media) {
                    if (m?.key?.id) childToParent.delete(m.key.id);
                }
                albums.delete(id);
            }
        }
        while (albums.size > maxAlbums) {
            const oldestKey = albums.keys().next().value;
            const oldest = albums.get(oldestKey);
            if (oldest) {
                for (const m of oldest.media) {
                    if (m?.key?.id) childToParent.delete(m.key.id);
                }
            }
            albums.delete(oldestKey);
        }
    }

    function ensureEntry(albumId, defaults = {}) {
        let entry = albums.get(albumId);
        if (!entry) {
            entry = {
                id: albumId,
                key: defaults.key || null,
                remoteJid: defaults.remoteJid || null,
                albumMessage: defaults.albumMessage || null,
                media: [],
                createdAt: Date.now(),
            };
            albums.set(albumId, entry);
            prune();
        }
        return entry;
    }

    function formatEntry(entry) {
        if (!entry) return null;
        const expected =
            (entry.albumMessage?.expectedImageCount || 0) +
            (entry.albumMessage?.expectedVideoCount || 0);
        return {
            ...entry,
            media: [...entry.media],
            expectedCount: expected,
            isComplete: expected > 0 ? entry.media.length >= expected : entry.media.length > 0,
        };
    }

    function track(msg) {
        if (!msg?.key?.id) return false;

        if (isAlbumMessage(msg)) {
            const content = normalizeMessageContent(msg.message);
            const entry = ensureEntry(msg.key.id, {
                key: msg.key,
                remoteJid: msg.key.remoteJid,
                albumMessage: content.albumMessage,
            });
            entry.key = msg.key;
            entry.remoteJid = msg.key.remoteJid || entry.remoteJid;
            entry.albumMessage = content.albumMessage;
            return true;
        }

        const assoc = getAlbumAssociation(msg);
        if (assoc) {
            const entry = ensureEntry(assoc.parentId, {
                key: assoc.parentKey,
                remoteJid: assoc.parentKey.remoteJid || msg.key.remoteJid,
            });
            if (!entry.media.some((m) => m.key?.id === msg.key.id)) {
                entry.media.push(msg);
            }
            childToParent.set(msg.key.id, assoc.parentId);
            return true;
        }

        return false;
    }

    function trackBatch(messages = []) {
        let count = 0;
        for (const msg of messages) {
            if (track(msg)) count++;
        }
        return count;
    }

    function getAlbum(messageId) {
        if (!messageId) return null;
        const direct = albums.get(messageId);
        if (direct) return formatEntry(direct);
        const parentId = childToParent.get(messageId);
        if (parentId && albums.has(parentId)) {
            return formatEntry(albums.get(parentId));
        }
        return null;
    }

    function getAlbumFromReply(replyMsgOrContext) {
        const ctx = extractContextInfo(replyMsgOrContext);
        const stanzaId = ctx?.stanzaId;
        if (!stanzaId) return null;
        return getAlbum(stanzaId);
    }

    return {
        track,
        trackBatch,
        getAlbum,
        getAlbumFromReply,
        clear: () => {
            albums.clear();
            childToParent.clear();
        },
        size: () => albums.size,
    };
}

/**
 * Downloads all media items from an album entry (or array of WAMessages) as Buffers.
 */
export async function downloadAlbumMedia(albumOrMessages, sock, { reupload = true } = {}) {
    const items = Array.isArray(albumOrMessages)
        ? albumOrMessages
        : Array.isArray(albumOrMessages?.media)
            ? albumOrMessages.media
            : [];

    const results = [];
    for (const item of items) {
        const content = normalizeMessageContent(item?.message);
        const type = getContentType(content);
        const buffer = await downloadMediaMessage(
            item,
            'buffer',
            {},
            reupload && sock?.updateMediaMessage
                ? { logger: sock.logger, reuploadRequest: sock.updateMediaMessage }
                : {}
        );
        results.push({
            key: item.key,
            type,
            caption: content?.[type]?.caption || '',
            mimetype: content?.[type]?.mimetype || '',
            buffer,
            message: item,
        });
    }
    return results;
}

/**
 * Sends a native WhatsApp album (`albumMessage` + linked `MEDIA_ALBUM` items).
 */
export async function sendAlbumMessage(sock, jid, medias, options = {}) {
    if (!Array.isArray(medias) || medias.length < 2) {
        throw new RangeError('sendAlbumMessage requires at least 2 media items');
    }
    for (const media of medias) {
        if (!media?.image && !media?.video) {
            throw new TypeError('Each media item in sendAlbumMessage must have an image or video property');
        }
    }

    const userJid = getSelfJid(sock);
    const delayMs = options.delay ?? 500;
    const cleanOptions = { ...options };
    delete cleanOptions.delay;

    const album = await generateWAMessageFromContent(
        jid,
        {
            albumMessage: {
                expectedImageCount: medias.filter((m) => m.image).length,
                expectedVideoCount: medias.filter((m) => m.video).length,
                ...cleanOptions,
            },
        },
        { userJid, ...cleanOptions }
    );

    await sock.relayMessage(jid, album.message, { messageId: album.key.id });

    const upload = async (readStream, opts) => {
        return sock.waUploadToServer(readStream, {
            ...opts,
            newsletter: isJidNewsletter(jid),
        });
    };

    for (const media of medias) {
        const payload = media.image
            ? { image: media.image, ...media, ...cleanOptions }
            : { video: media.video, ...media, ...cleanOptions };

        const msg = await generateWAMessage(jid, payload, {
            userJid,
            upload,
            ...cleanOptions,
        });

        msg.message.messageContextInfo = {
            messageSecret: crypto.randomBytes(32),
            messageAssociation: {
                associationType: MEDIA_ALBUM_TYPE,
                parentMessageKey: album.key,
            },
        };

        await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
        await delay(delayMs);
    }

    return album;
}

/**
 * Safely attaches album helpers onto `sock` without overwriting existing properties
 * and hooks `messages.upsert` to track incoming albums.
 */
export function attachAlbum(sock, { albumStore = createAlbumStore() } = {}) {
    if (!sock) throw new TypeError('attachAlbum requires a valid Baileys socket');

    const safeAttach = (name, fn) => {
        if (sock[name] === undefined) {
            sock[name] = fn;
        }
    };

    safeAttach('albumStore', albumStore);
    safeAttach('getAlbumFromReply', (replyMsg) => albumStore.getAlbumFromReply(replyMsg));
    safeAttach('downloadAlbumMedia', (albumOrMsgs, opts) => downloadAlbumMedia(albumOrMsgs, sock, opts));
    safeAttach('sendAlbumMessage', (jid, medias, opts) => sendAlbumMessage(sock, jid, medias, opts));

    if (!sock._albumHooked && sock.ev?.on) {
        sock._albumHooked = true;
        sock.ev.on('messages.upsert', ({ messages }) => {
            if (Array.isArray(messages)) {
                albumStore.trackBatch(messages);
            }
        });
    }

    return albumStore;
}

export default {
    isAlbumMessage,
    getAlbumAssociation,
    createAlbumStore,
    downloadAlbumMedia,
    sendAlbumMessage,
    attachAlbum,
};
