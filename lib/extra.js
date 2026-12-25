import crypto from 'node:crypto';
import fsP from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import axios from 'axios';
import {
    STORIES_JID,
    WAProto,
    delay,
    generateMessageID,
    generateWAMessage,
    generateWAMessageContent,
    generateWAMessageFromContent,
    isJidGroup,
    jidNormalizedUser,
    prepareWAMessageMedia,
} from '@whiskeysockets/baileys';

const execFileAsync = promisify(execFile);

function getSelfJid(sock) {
    return jidNormalizedUser(sock?.authState?.creds?.me?.id || sock?.user?.id || '');
}

async function extractVideoFrame(videoUrl) {
    const tmpFile = path.join(os.tmpdir(), `waextra-frame-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
    try {
        await execFileAsync('ffmpeg', [
            '-y', '-i', videoUrl,
            '-vframes', '1', '-f', 'image2', '-q:v', '2',
            tmpFile,
        ], { timeout: 15000 });
        return await fsP.readFile(tmpFile);
    } finally {
        await fsP.unlink(tmpFile).catch(() => {});
    }
}

/**
 * Sends a WhatsApp status (`status@broadcast`) and mentions private users or groups.
 */
export async function sendStatusMentions(sock, jids = [], content = {}) {
    const userJid = getSelfJid(sock);
    const allUsers = new Set([userJid]);

    for (const id of jids) {
        if (isJidGroup(id)) {
            const metadata = await sock.groupMetadata(id);
            metadata.participants.forEach((p) => allUsers.add(jidNormalizedUser(p.id)));
        } else {
            allUsers.add(jidNormalizedUser(id));
        }
    }

    const uniqueUsers = Array.from(allUsers);
    const randomHex = () => '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
    const isMedia = Boolean(content.image || content.video || content.audio);
    const isAudio = Boolean(content.audio);
    const msgContent = { ...content };

    if (isMedia && !isAudio && msgContent.text) {
        msgContent.caption = msgContent.text;
        delete msgContent.text;
    }

    const msg = await generateWAMessage(STORIES_JID, msgContent, {
        userJid,
        upload: sock.waUploadToServer,
        font: !isMedia ? content.font ?? Math.floor(Math.random() * 9) : undefined,
        textColor: !isMedia ? content.textColor || randomHex() : undefined,
        backgroundColor: !isMedia || isAudio ? content.backgroundColor || randomHex() : undefined,
        ptt: isAudio ? (typeof content.ptt === 'boolean' ? content.ptt : true) : undefined,
    });

    await sock.relayMessage(STORIES_JID, msg.message, {
        messageId: msg.key.id,
        statusJidList: uniqueUsers,
        additionalNodes: [{
            tag: 'meta',
            attrs: {},
            content: [{
                tag: 'mentioned_users',
                attrs: {},
                content: jids.map((id) => ({
                    tag: 'to',
                    attrs: { jid: jidNormalizedUser(id) },
                })),
            }],
        }],
    });

    for (const id of jids) {
        const normalizedId = jidNormalizedUser(id);
        const isPrivate = !isJidGroup(normalizedId);
        const type = isPrivate ? 'statusMentionMessage' : 'groupStatusMentionMessage';
        const statusMsg = await generateWAMessageFromContent(
            normalizedId,
            {
                [type]: {
                    message: {
                        protocolMessage: { key: msg.key, type: 25 },
                    },
                },
                messageContextInfo: { messageSecret: crypto.randomBytes(32) },
            },
            { userJid }
        );

        await sock.relayMessage(normalizedId, statusMsg.message, {
            additionalNodes: [{
                tag: 'meta',
                attrs: isPrivate ? { is_status_mention: 'true' } : { is_group_status_mention: 'true' },
            }],
        });
        await delay(2000);
    }

    return msg;
}

/**
 * Sends a Group Story (`groupStatusMessageV2`).
 */
export async function sendGroupStory(sock, jid, storyData = {}) {
    const payload = storyData?.audio && !storyData.message
        ? { ...storyData, ptt: storyData.ptt !== false }
        : storyData;

    const messageContent = payload.message
        ? payload
        : await generateWAMessageContent(payload, { upload: sock.waUploadToServer });

    const innerMsg = messageContent.message || messageContent;
    const msgKey = Object.keys(innerMsg).find((k) => innerMsg[k] && typeof innerMsg[k] === 'object');
    if (msgKey) {
        innerMsg[msgKey].contextInfo = innerMsg[msgKey].contextInfo || {};
        innerMsg[msgKey].contextInfo.isGroupStatus = true;
        if (!innerMsg[msgKey].contextInfo.statusSourceType) {
            if (innerMsg.imageMessage) innerMsg[msgKey].contextInfo.statusSourceType = 0;
            else if (innerMsg.videoMessage) innerMsg[msgKey].contextInfo.statusSourceType = 1;
            else if (innerMsg.audioMessage) innerMsg[msgKey].contextInfo.statusSourceType = 3;
            else if (innerMsg.extendedTextMessage) innerMsg[msgKey].contextInfo.statusSourceType = 4;
        }
    }

    return sock.relayMessage(
        jid,
        { groupStatusMessageV2: { message: innerMsg } },
        { messageId: generateMessageID() }
    );
}

/**
 * Sends a Motion Photo (parent image + linked video with `associationType: 12`).
 */
export async function sendMotion(sock, jid, { video, caption, ...rest } = {}, quoted) {
    const userJid = getSelfJid(sock);
    const videoUrl = video && typeof video === 'object' ? video.url : video;

    let thumbBuffer;
    if (typeof videoUrl === 'string' && /^https?:\/\//i.test(videoUrl)) {
        try {
            thumbBuffer = await extractVideoFrame(videoUrl);
        } catch {
            thumbBuffer = undefined;
        }
    }

    if (!thumbBuffer) {
        const fallback = await generateWAMessage(jid, { video, caption, ...rest }, {
            userJid,
            quoted,
            upload: sock.waUploadToServer,
        });
        await sock.relayMessage(jid, fallback.message, { messageId: fallback.key.id });
        return fallback;
    }

    const parent = await generateWAMessage(jid, { image: thumbBuffer, caption }, {
        userJid,
        quoted,
        upload: sock.waUploadToServer,
    });
    await sock.relayMessage(jid, parent.message, { messageId: parent.key.id });

    const child = await generateWAMessage(jid, { video, ...rest }, {
        userJid,
        upload: sock.waUploadToServer,
    });
    child.message.messageContextInfo = {
        ...(child.message.messageContextInfo || {}),
        messageAssociation: {
            associationType: 12,
            parentMessageKey: parent.key,
        },
    };
    await sock.relayMessage(jid, child.message, { messageId: child.key.id });
    return parent;
}

/**
 * Sends an interactive Event message (`eventMessage`).
 */
export async function sendEvent(sock, jid, eventData = {}, quoted) {
    const msg = await generateWAMessageFromContent(
        jid,
        {
            viewOnceMessage: {
                message: {
                    messageContextInfo: {
                        deviceListMetadata: {},
                        deviceListMetadataVersion: 2,
                        messageSecret: crypto.randomBytes(32),
                        supportPayload: JSON.stringify({
                            version: 2,
                            is_ai_message: true,
                            should_show_system_message: true,
                            ticket_id: crypto.randomBytes(16).toString('hex'),
                        }),
                    },
                    eventMessage: {
                        contextInfo: {
                            mentionedJid: [jid],
                            participant: jid,
                            remoteJid: 'status@broadcast',
                            ...(eventData.newsletter
                                ? {
                                    forwardedNewsletterMessageInfo: {
                                        newsletterName: eventData.newsletter.newsletterName,
                                        newsletterJid: eventData.newsletter.newsletterJid,
                                        serverMessageId: 1,
                                    },
                                }
                                : {}),
                        },
                        isCanceled: eventData.isCanceled || false,
                        name: eventData.name,
                        description: eventData.description,
                        location: eventData.location || {
                            degreesLatitude: 0,
                            degreesLongitude: 0,
                            name: 'Location',
                        },
                        joinLink: eventData.joinLink || '',
                        startTime: typeof eventData.startTime === 'string'
                            ? parseInt(eventData.startTime, 10)
                            : eventData.startTime || Date.now(),
                        endTime: typeof eventData.endTime === 'string'
                            ? parseInt(eventData.endTime, 10)
                            : eventData.endTime || Date.now() + 3600000,
                        extraGuestsAllowed: eventData.extraGuestsAllowed !== false,
                    },
                },
            },
        },
        { quoted, userJid: getSelfJid(sock) }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends a Poll Result Snapshot message (`pollResultSnapshotMessage`).
 */
export async function sendPollResult(sock, jid, pollData = {}, quoted) {
    const msg = await generateWAMessageFromContent(
        jid,
        {
            pollResultSnapshotMessage: {
                name: pollData.name,
                pollVotes: (pollData.pollVotes || []).map((vote) => ({
                    optionName: vote.optionName,
                    optionVoteCount: typeof vote.optionVoteCount === 'number'
                        ? vote.optionVoteCount.toString()
                        : vote.optionVoteCount,
                })),
                contextInfo: pollData.newsletter
                    ? {
                        isForwarded: true,
                        forwardingScore: 1,
                        forwardedNewsletterMessageInfo: {
                            newsletterName: pollData.newsletter.newsletterName,
                            newsletterJid: pollData.newsletter.newsletterJid,
                            serverMessageId: 1000,
                            contentType: 'UPDATE',
                        },
                    }
                    : undefined,
            },
        },
        { userJid: getSelfJid(sock), quoted }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends a Request Payment message (`requestPaymentMessage`).
 */
export async function sendPayment(sock, jid, data = {}, quoted) {
    let notes = {};
    if (data.sticker?.stickerMessage) {
        notes = {
            stickerMessage: {
                ...data.sticker.stickerMessage,
                contextInfo: {
                    stanzaId: quoted?.key?.id,
                    participant: quoted?.key?.participant || data.sender,
                    quotedMessage: quoted?.message,
                },
            },
        };
    } else if (data.note) {
        notes = {
            extendedTextMessage: {
                text: data.note,
                contextInfo: {
                    stanzaId: quoted?.key?.id,
                    participant: quoted?.key?.participant || data.sender,
                    quotedMessage: quoted?.message,
                },
            },
        };
    }

    const msg = await generateWAMessageFromContent(
        jid,
        {
            requestPaymentMessage: WAProto.Message.RequestPaymentMessage.fromObject({
                expiryTimestamp: data.expiry || 0,
                amount1000: data.amount || 0,
                currencyCodeIso4217: data.currency || 'IDR',
                requestFrom: data.from || '0@s.whatsapp.net',
                noteMessage: notes,
                background: data.background ?? {
                    id: 'DEFAULT',
                    placeholderArgb: 0xFFF0F0F0,
                },
            }),
        },
        { quoted, userJid: getSelfJid(sock) }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends an interactive Product card message.
 */
export async function sendProduct(sock, jid, productData = {}, quoted) {
    const {
        title,
        description,
        thumbnail,
        productId,
        retailerId,
        url,
        body = '',
        footer = '',
        buttons = [],
        priceAmount1000 = null,
        currencyCode = 'IDR',
    } = productData;

    let productImage;
    if (Buffer.isBuffer(thumbnail)) {
        const { imageMessage } = await generateWAMessageContent(
            { image: thumbnail },
            { upload: sock.waUploadToServer }
        );
        productImage = imageMessage;
    } else if (typeof thumbnail === 'object' && thumbnail?.url) {
        const { imageMessage } = await generateWAMessageContent(
            { image: { url: thumbnail.url } },
            { upload: sock.waUploadToServer }
        );
        productImage = imageMessage;
    }

    const msg = await generateWAMessageFromContent(
        jid,
        {
            viewOnceMessage: {
                message: {
                    interactiveMessage: {
                        body: { text: body },
                        footer: { text: footer },
                        header: {
                            title,
                            hasMediaAttachment: true,
                            productMessage: {
                                product: {
                                    productImage,
                                    productId,
                                    title,
                                    description,
                                    currencyCode,
                                    priceAmount1000,
                                    retailerId,
                                    url,
                                    productImageCount: 1,
                                },
                                businessOwnerJid: '0@s.whatsapp.net',
                            },
                        },
                        nativeFlowMessage: { buttons },
                    },
                },
            },
        },
        { quoted, userJid: getSelfJid(sock) }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends an Order card message (`orderMessage`).
 */
export async function sendOrder(sock, jid, orderData = {}, quoted) {
    let thumbnail = null;
    if (orderData.thumbnail) {
        if (Buffer.isBuffer(orderData.thumbnail)) {
            thumbnail = orderData.thumbnail;
        } else if (typeof orderData.thumbnail === 'string') {
            try {
                const res = await axios.get(orderData.thumbnail, { responseType: 'arraybuffer' });
                thumbnail = Buffer.from(res.data);
            } catch {
                thumbnail = null;
            }
        }
    }

    const msg = await generateWAMessageFromContent(
        jid,
        {
            orderMessage: {
                orderId: orderData.orderId ?? generateMessageID().slice(0, 15).toUpperCase(),
                thumbnail,
                itemCount: orderData.itemCount || 0,
                status: orderData.status ?? 'ACCEPTED',
                surface: orderData.surface ?? 'CATALOG',
                message: orderData.message,
                orderTitle: orderData.orderTitle,
                sellerJid: orderData.sellerJid ?? '0@whatsapp.net',
                token: orderData.token ?? '',
                totalAmount1000: orderData.totalAmount1000 || 0,
                totalCurrencyCode: orderData.totalCurrencyCode || 'IDR',
                messageVersion: orderData.messageVersion ?? 2,
            },
        },
        { quoted, userJid: getSelfJid(sock) }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends an Order card followed by payment CTA buttons (`cta_url` / `cta_copy`).
 */
export async function sendOrderPay(sock, jid, order = {}, quoted) {
    const items = Array.isArray(order.items) ? order.items : [];
    if (!items.length) throw new TypeError('sendOrderPay requires at least one item');
    if (!order.paymentUrl && !order.paymentCode) {
        throw new TypeError('sendOrderPay requires paymentUrl and/or paymentCode');
    }

    const currency = order.currency || 'IDR';
    const fmt = (n) => new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency,
        maximumFractionDigits: currency === 'IDR' ? 0 : 2,
    }).format(n);

    const total = items.reduce((sum, it) => sum + (Number(it.price) || 0) * (Number(it.qty) || 1), 0);
    const orderId = order.orderId ?? generateMessageID().slice(0, 12).toUpperCase();
    const itemCount = items.reduce((sum, it) => sum + (Number(it.qty) || 1), 0);

    const card = await sendOrder(sock, jid, {
        orderId,
        thumbnail: order.thumbnail,
        itemCount,
        message: order.note || '',
        orderTitle: order.title || `Order #${orderId}`,
        totalAmount1000: Math.round(total * 1000),
        totalCurrencyCode: currency,
        sellerJid: order.sellerJid,
        token: order.token,
        status: order.status,
    }, quoted);

    const lines = items.map((it) => `• ${it.name} x${it.qty ?? 1} - ${fmt((Number(it.price) || 0) * (Number(it.qty) || 1))}`);
    const text = [`Order #${orderId}`, ...lines, '', `Total: ${fmt(total)}`].join('\n');

    const buttons = [];
    if (order.paymentUrl) {
        buttons.push({
            name: 'cta_url',
            buttonParamsJson: JSON.stringify({
                display_text: order.buttonText || 'Review and pay',
                url: order.paymentUrl,
                merchant_url: order.paymentUrl,
            }),
        });
    }
    if (order.paymentCode) {
        buttons.push({
            name: 'cta_copy',
            buttonParamsJson: JSON.stringify({
                display_text: order.paymentCodeLabel || 'Salin kode bayar',
                copy_code: String(order.paymentCode),
            }),
        });
    }
    for (const extra of order.extraButtons || []) buttons.push(extra);

    const msg = await generateWAMessage(
        jid,
        { text, footer: order.footer || '', interactiveButtons: buttons },
        { userJid: getSelfJid(sock), upload: sock.waUploadToServer, quoted }
    );
    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return { orderId, total, order: card, pay: msg };
}

/**
 * Sends a Sticker Pack (`stickerPackMessage`) via standard Baileys content generation.
 */
export async function sendStickerPack(sock, jid, stickerPack, quoted) {
    const msg = await generateWAMessage(
        jid,
        { stickerPack },
        { userJid: getSelfJid(sock), quoted, upload: sock.waUploadToServer }
    );
    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Sends a Sticker Annotation (`STICKER_ANNOTATION`, `associationType: 11`) attached to a message.
 */
export async function sendStickerAnnotation(sock, jid, sticker, target, messageIndex) {
    const parentMessageKey = target?.key || target;
    let stickerMessage = sticker;

    const isRawMedia = Buffer.isBuffer(sticker)
        || typeof sticker === 'string'
        || (Boolean(sticker?.url) && !sticker?.mediaKey && !sticker?.directPath);

    if (isRawMedia) {
        const mediaInput = Buffer.isBuffer(sticker)
            ? { sticker }
            : typeof sticker === 'string'
            ? { sticker: { url: sticker } }
            : { sticker };
        const media = await prepareWAMessageMedia(mediaInput, { upload: sock.waUploadToServer });
        stickerMessage = media.stickerMessage;
    } else if (sticker?.stickerMessage) {
        stickerMessage = sticker.stickerMessage;
    }

    const messageId = generateMessageID();
    await sock.relayMessage(
        jid,
        {
            stickerMessage,
            messageContextInfo: {
                messageSecret: crypto.randomBytes(32),
                messageAssociation: {
                    associationType: 11,
                    parentMessageKey,
                    ...(messageIndex !== undefined ? { messageIndex } : {}),
                },
            },
        },
        { messageId }
    );

    return messageId;
}

/**
 * Sends a `limited_time_offer` tag card interactive message.
 */
export async function sendTag(sock, jid, tagData = {}, quoted) {
    const {
        text = '',
        title = '',
        url = '',
        copyCode = '',
        copy_code,
        image,
        buttons = [],
        expiresAt,
        expiration_time,
    } = tagData;

    const rawExpiry = expiresAt ?? expiration_time;
    let expirationTime;
    if (rawExpiry instanceof Date) {
        expirationTime = rawExpiry.getTime();
    } else if (typeof rawExpiry === 'number' && Number.isFinite(rawExpiry)) {
        expirationTime = rawExpiry;
    } else if (typeof rawExpiry === 'string' && rawExpiry.trim()) {
        const parsed = new Date(rawExpiry).getTime();
        expirationTime = Number.isFinite(parsed) ? parsed : Date.now() + 365 * 24 * 60 * 60 * 1000;
    } else {
        const defaultDate = new Date();
        defaultDate.setFullYear(defaultDate.getFullYear() + 1);
        expirationTime = defaultDate.getTime();
    }

    let imageMessage;
    if (image) {
        const mediaInput = Buffer.isBuffer(image)
            ? { image }
            : typeof image === 'string'
            ? { image: { url: image } }
            : { image };
        const media = await prepareWAMessageMedia(mediaInput, { upload: sock.waUploadToServer });
        imageMessage = media.imageMessage;
    }

    const msg = generateWAMessageFromContent(
        jid,
        {
            viewOnceMessage: {
                message: {
                    messageContextInfo: {
                        deviceListMetadata: {},
                        deviceListMetadataVersion: 2,
                    },
                    interactiveMessage: WAProto.Message.InteractiveMessage.create({
                        body: WAProto.Message.InteractiveMessage.Body.create({ text }),
                        header: WAProto.Message.InteractiveMessage.Header.create({
                            hasMediaAttachment: Boolean(imageMessage),
                            ...(imageMessage ? { imageMessage } : {}),
                        }),
                        nativeFlowMessage: WAProto.Message.InteractiveMessage.NativeFlowMessage.create({
                            buttons,
                            messageParamsJson: JSON.stringify({
                                limited_time_offer: {
                                    text: title,
                                    url,
                                    copy_code: copy_code ?? copyCode,
                                    expiration_time: expirationTime,
                                },
                            }),
                        }),
                    }),
                },
            },
        },
        { userJid: getSelfJid(sock), quoted }
    );

    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
    return msg;
}

/**
 * Safely attaches extra helpers onto `sock` without overwriting any existing
 * `sock` properties or methods.
 */
export function attachExtra(sock) {
    if (!sock) throw new TypeError('attachExtra requires a valid Baileys socket');

    const safeAttach = (name, fn) => {
        if (sock[name] === undefined) {
            sock[name] = fn;
        }
    };

    safeAttach('sendStatusMentions', (jids, content) => sendStatusMentions(sock, jids, content));
    safeAttach('sendGroupStory', (jid, storyData) => sendGroupStory(sock, jid, storyData));
    safeAttach('sendMotion', (jid, content, quoted) => sendMotion(sock, jid, content, quoted));
    safeAttach('sendEvent', (jid, eventData, quoted) => sendEvent(sock, jid, eventData, quoted));
    safeAttach('sendPollResult', (jid, pollData, quoted) => sendPollResult(sock, jid, pollData, quoted));
    safeAttach('sendPayment', (jid, data, quoted) => sendPayment(sock, jid, data, quoted));
    safeAttach('sendProduct', (jid, productData, quoted) => sendProduct(sock, jid, productData, quoted));
    safeAttach('sendOrder', (jid, orderData, quoted) => sendOrder(sock, jid, orderData, quoted));
    safeAttach('sendOrderPay', (jid, order, quoted) => sendOrderPay(sock, jid, order, quoted));
    safeAttach('sendStickerPack', (jid, stickerPack, quoted) => sendStickerPack(sock, jid, stickerPack, quoted));
    safeAttach('sendStickerAnnotation', (jid, sticker, target, messageIndex) => sendStickerAnnotation(sock, jid, sticker, target, messageIndex));
    safeAttach('sendTag', (jid, tagData, quoted) => sendTag(sock, jid, tagData, quoted));
}

export default {
    sendStatusMentions,
    sendGroupStory,
    sendMotion,
    sendEvent,
    sendPollResult,
    sendPayment,
    sendProduct,
    sendOrder,
    sendOrderPay,
    sendStickerPack,
    sendStickerAnnotation,
    sendTag,
    attachExtra,
};
