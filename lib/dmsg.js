'use strict';

const debug = false;

const DELETE_ATTEMPTS = 1; 

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function dmsg(conn, chatId, stanzaId, opts = {}) {
    const isFromMe = opts.fromMe;

    /*if (!debug && isFromMe === true) {
        if (!debug) console.log(`[DMSG] Menghapus pesan sendiri (1x native)...`);
        return await conn.sendMessage(chatId, {
            delete: {
                remoteJid: chatId,
                id: stanzaId,
                fromMe: true
            }
        }).then(() => ({ ok: true })).catch(e => {
            console.error('[DMSG FAILED] Gagal hapus pesan sendiri:', e);
            return { ok: false, error: e };
        });
    } */

    console.log(`[DMSG] Menerima reaction dmsg...`)
    if (debug) console.log(`\n[DMSG] Memulai trik protocol untuk pesan: ${stanzaId}`);

    const tempId = await conn.relayMessage(
        chatId,
        {
            groupStatusMessageV2: {
                message: {
                    extendedTextMessage: {
                        text: '',
                        contextInfo: {
                            isGroupStatus: true
                        }
                    }
                }
            }
        },
        {}
    );

    if (debug) console.log(`[DMSG] TempId dibuat: ${tempId}`);

    let mentionedJid = [];
    try {
        const groupMetadata = await conn.groupMetadata(chatId);
        mentionedJid = groupMetadata.participants.map(v => v.id);
    } catch (e) {
        console.error('[DMSG ERROR] Gagal ambil metadata grup:', e.message || e);
    }

    if (debug) console.log(`[DMSG] Mengirim protocol edit...`);
    const tempId2 = await conn.relayMessage(
        chatId,
        {
            protocolMessage: {
                key: {
                    jid: chatId,
                    fromMe: true,
                    id: tempId
                },
                type: 14,
                editedMessage: {
                    extendedTextMessage: {
                        text: '\0',
                        contextInfo: {
                            isGroupStatus: false,
                            mentionedJid
                        }
                    }
                }
            }
        },
        {
            messageId: stanzaId
        }
    );

    if (debug) console.log(`[DMSG] Protocol edit terkirim. TempId2: ${tempId2}`);

    await delay(100);

    if (debug) console.log(`[DMSG] Cleanup temp messages (${DELETE_ATTEMPTS}x tempId + 1x tempId2)...`);

    const promises = [];
    
    for (let i = 0; i < DELETE_ATTEMPTS; i++) {
        promises.push(
            conn.sendMessage(chatId, {
                delete: { remoteJid: chatId, id: tempId, fromMe: true }
            }).catch(e => console.error('[DMSG CLEANUP ERROR 1]', e.message))
        );
    }
    
    promises.push(
        conn.sendMessage(chatId, {
            delete: { remoteJid: chatId, id: tempId2, fromMe: true }
        }).catch(e => console.error('[DMSG CLEANUP ERROR 2]', e.message))
    );

    await Promise.allSettled(promises);

    if (debug) console.log(`[DMSG] Selesai!\n`);
    return { ok: true };
}

function getReactionMessage(m) {
    return m?.msg?.reactionMessage || m?.message?.reactionMessage || null;
}

function isDeleteReaction(m, triggers = ['🗑️']) {
    const reaction = getReactionMessage(m);
    if (!reaction || !reaction.text) return false;
    
    const normalize = (str) => str.replace(/\uFE0F/g, '');
    const cleanText = normalize(reaction.text);
    
    return triggers.some(t => normalize(t) === cleanText);
}
export default { dmsg, isDeleteReaction, delay };
