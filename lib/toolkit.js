import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { jidNormalizedUser, prepareWAMessageMedia } from '@whiskeysockets/baileys';

const execFileAsync = promisify(execFile);

function parseDomain(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, '') || url;
    } catch {
        return url;
    }
}

function formatFavicon(favicon) {
    if (!favicon) return undefined;
    if (typeof favicon === 'object' && favicon.url) {
        return {
            url: favicon.url,
            width: favicon.width ?? 80,
            height: favicon.height ?? 80,
        };
    }
    if (typeof favicon === 'string') {
        return { url: favicon, width: 80, height: 80 };
    }
    return undefined;
}

function extractIE(text, { extract = true, hyperlink = true, citation = true, latex = true, sourceMap } = {}) {
    if (!extract) return { text, ie: [], inline_entities: [] };
    
    const createIE = (type, ie) => {
        if (type === 'hyperlink') {
            return {
                key: ie.key,
                metadata: {
                    display_name: ie.text,
                    is_trusted: ie.is_trusted,
                    url: ie.url,
                    __typename: 'GenAIInlineLinkItem',
                },
            };
        }
        if (type === 'citation') {
            const fav = formatFavicon(ie.favicon);
            const domain = ie.display_name || parseDomain(ie.url);
            const title = ie.title || domain;
            return {
                key: ie.key,
                metadata: {
                    __typename: 'GenAISearchCitationItem',
                    reference_id: ie.reference_id,
                    reference_url: ie.url,
                    reference_title: title,
                    reference_display_name: domain,
                    sources: [
                        {
                            source_type: 'THIRD_PARTY',
                            source_display_name: domain,
                            source_subtitle: title,
                            source_url: ie.url,
                            ...(fav ? { favicon: fav } : {}),
                        },
                    ],
                },
            };
        }
        if (type === 'latex') {
            return {
                key: ie.key,
                metadata: {
                    latex_expression: ie.text,
                    latex_image: {
                        url: ie.url,
                        width: Number(ie.width) || 100,
                        height: Number(ie.height) || 100,
                    },
                    font_height: Number(ie.font_height) || 83.333333333333,
                    padding: Number(ie.padding) || 15,
                    __typename: 'GenAILatexItem',
                },
            };
        }
    };

    let ie = [];
    let inline_entities = [];
    let result = '';
    let last = 0;
    let citation_index = 1;
    let hyperlink_index = 0;
    let latex_index = 0;
    let stack = [];

    for (let i = 0; i < text.length; i++) {
        if (text[i] === '[' && text[i - 1] !== '\\') {
            stack.push(i);
        } else if (text[i] === ']' && (text[i + 1] === '(' || text[i + 1] === '<')) {
            let start = stack.pop();
            if (start == null) continue;
            let open = text[i + 1];
            let close = open === '(' ? ')' : '>';
            let type = open === '(' ? 'link' : 'latex';
            let end = i + 2;
            let depth = 1;

            while (end < text.length && depth) {
                if (text[end] === open && text[end - 1] !== '\\') depth++;
                else if (text[end] === close && text[end - 1] !== '\\') depth--;
                end++;
            }
            if (depth) continue;

            let raw = text.slice(start + 1, i).trim();
            let url = text.slice(i + 2, end - 1).trim();
            let key, tag, data;

            if (type === 'latex') {
                if (!latex) continue;
                let [txt = '', width = null, height = null, font_height = null, padding = null] = raw.split('|');
                key = `\u004E\u0049\u0058\u0045\u004C_LATEX_${latex_index++}`;
                tag = `{{${key}}}${txt || 'image'}{{/${key}}}`;
                data = { type: 'latex', ie: { key, text: txt, url, width, height, font_height, padding } };
            } else if (raw) {
                if (!hyperlink) continue;
                const trusted = !url.startsWith('!');
                if (!trusted) url = url.slice(1);
                key = `\u004E\u0049\u0058\u0045\u004C_HYPERLINK_${hyperlink_index++}`;
                tag = `{{${key}}}${url}{{/${key}}}`;
                data = { type: 'hyperlink', ie: { key, text: raw, url, is_trusted: trusted } };
            } else {
                if (!citation) continue;
                const parts = url.split('|').map((s) => s.trim());
                const cleanUrl = parts[0] || '';
                const mapped = sourceMap instanceof Map ? sourceMap.get(cleanUrl) : sourceMap?.[cleanUrl];
                const domain = parseDomain(cleanUrl);
                const title = parts[1] || mapped?.title || domain;
                const displayName = parts[2] || mapped?.subtitle || domain;
                const favicon = parts[3] || mapped?.favicon;
                key = `\u004E\u0049\u0058\u0045\u004C_CITATION_${citation_index - 1}`;
                tag = `{{${key}}}${cleanUrl}{{/${key}}}`;
                data = {
                    type: 'citation',
                    ie: {
                        reference_id: citation_index++,
                        key,
                        text: '',
                        url: cleanUrl,
                        title,
                        display_name: displayName,
                        favicon,
                    },
                };
            }

            result += text.slice(last, start) + tag;
            last = end;
            ie.push(data);
            const entity = createIE(data.type, data.ie);
            if (entity) inline_entities.push(entity);
            i = end - 1;
        }
    }
    result += text.slice(last);
    return { text: result, ie, inline_entities };
}

async function waitAllPromises(input) {
    const isPromise = (v) => v && typeof v.then === 'function';
    const isObject = (v) => v && typeof v === 'object';
    const deep = async (v) => {
        if (isPromise(v)) return deep(await v);
        if (Array.isArray(v)) return Promise.all(v.map(deep));
        if (isObject(v)) {
            const entries = await Promise.all(Object.entries(v).map(async ([k, val]) => [k, await deep(val)]));
            return Object.fromEntries(entries);
        }
        return v;
    };
    return deep(await input);
}

class AIRichError extends Error {
    constructor(message, code, meta = {}) {
        super(message);
        this.name = 'AIRichError';
        this.code = code;
        Object.assign(this, meta);
    }
}

class ItemNotFoundError extends AIRichError {
    constructor(id, availableIds = []) {
        super(`Item id "${id}" not found${availableIds.length ? ` (available: ${availableIds.join(', ')})` : ' (no items have an id yet)'}`, 'ITEM_NOT_FOUND', { id, availableIds });
        this.name = 'ItemNotFoundError';
    }
}

class DuplicateIdError extends AIRichError {
    constructor(id) {
        super(`Item id "${id}" already exists`, 'DUPLICATE_ID', { id });
        this.name = 'DuplicateIdError';
    }
}

class InvalidTargetError extends AIRichError {
    constructor(message, meta = {}) {
        super(message, 'INVALID_TARGET', meta);
        this.name = 'InvalidTargetError';
    }
}

class ContentValidationError extends AIRichError {
    constructor(message, meta = {}) {
        super(message, 'CONTENT_VALIDATION', meta);
        this.name = 'ContentValidationError';
    }
}

class BaseBuilder {
    constructor() {
        this._title = '';
        this._subtitle = '';
        this._body = '';
        this._footer = '';
        this._contextInfo = {};
        this._extraPayload = {};
    }
    setTitle(title) {
        if (typeof title !== 'string') throw new TypeError('Title must be a string');
        this._title = title;
        return this;
    }
    setSubtitle(subtitle) {
        if (typeof subtitle !== 'string') throw new TypeError('Subtitle must be a string');
        this._subtitle = subtitle;
        return this;
    }
    setBody(body) {
        if (typeof body !== 'string') throw new TypeError('Body must be a string');
        this._body = body;
        return this;
    }
    setFooter(footer) {
        if (typeof footer !== 'string') throw new TypeError('Footer must be a string');
        this._footer = footer;
        return this;
    }
    setContextInfo(obj) {
        if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new TypeError('ContextInfo must be a plain object');
        this._contextInfo = obj;
        return this;
    }
    addPayload(obj) {
        if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new TypeError('Payload must be a plain object');
        Object.assign(this._extraPayload, obj);
        return this;
    }
}

class Toolkit {
    static extractIE(text, options) {
        return extractIE(text, options);
    }
    static async resize(buffer, x, y, fit = 'cover') {
        return await sharp(buffer)
            .resize(x, y, { fit, position: 'center', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer();
    }
    static async waitAllPromises(input) {
        return await waitAllPromises(input);
    }
    static async fetchBuffer(url, options = {}, { silent = true } = {}) {
        try {
            let response = await fetch(url, options);
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            return Buffer.from(await response.arrayBuffer());
        } catch (error) {
            if (silent) return Buffer.alloc(0);
            throw error;
        }
    }
    static async toUrl(_client, path, mediaType = 'document') {
        if (!path) throw new Error('Url or buffer needed');
        const media = await prepareWAMessageMedia(
            { [mediaType]: Buffer.isBuffer(path) ? path : { url: path } },
            { upload: _client.waUploadToServer, jid: '\u0040\u006e\u0065\u0077\u0073\u006c\u0065\u0074\u0074\u0065\u0072' }
        );
        return Object.values(media)[0]?.url;
    }
    static async resolveMedia(_client, media, mediaType = 'image', { resolveUrl = false, resolveWAUrl = false, result = 'url', resize = false, width = 300, height = 300 } = {}) {
        const isUrl = (str) => /^https?:\/\/.+/i.test(str);
        const isWAUrl = (str) => /^https?:\/\/[^/]*\.whatsapp\.net\//i.test(str);
        if (Array.isArray(media)) {
            return Promise.all(
                media.map((item) => Toolkit.resolveMedia(_client, item, mediaType, { resolveUrl, resolveWAUrl, result, resize, width, height }))
            );
        }
        if (typeof media === 'string' && isUrl(media)) {
            if (isWAUrl(media)) {
                if (resolveWAUrl) {
                    media = await Toolkit.fetchBuffer(media, {}, { silent: true });
                } else if (!resolveUrl) {
                    if (result === 'url') return media;
                    media = await Toolkit.fetchBuffer(media, {}, { silent: true });
                }
            } else {
                if (!resolveUrl) {
                    if (result === 'url') return media;
                    media = await Toolkit.fetchBuffer(media, {}, { silent: true });
                } else {
                    media = await Toolkit.fetchBuffer(media, {}, { silent: true });
                }
            }
        }
        if (typeof media === 'string' && !isUrl(media)) {
            media = Buffer.from(media, 'base64');
        }
        if (!Buffer.isBuffer(media) || !media.length) return;
        if (resize && Buffer.isBuffer(media)) {
            media = await Toolkit.resize(media, width, height);
        }
        if (result === 'buffer') return media;
        if (result === 'base64') return media.toString('base64');
        return Toolkit.toUrl(_client, media, mediaType);
    }
    static getMp4Duration(buffer, { silent = true } = {}) {
        try {
            if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
                throw new Error('Invalid MP4 buffer');
            }
            const findBox = (buf, start, end, target) => {
                let offset = start;
                while (offset + 8 <= end) {
                    let size = buf.readUInt32BE(offset);
                    const type = buf.toString('ascii', offset + 4, offset + 8);
                    let headerSize = 8;
                    if (size === 1) {
                        if (offset + 16 > end) break;
                        size = Number(buf.readBigUInt64BE(offset + 8));
                        headerSize = 16;
                    } else if (size === 0) {
                        size = end - offset;
                    }
                    if (size < headerSize || offset + size > end) break;
                    if (type === target) {
                        return { start: offset + headerSize, end: offset + size };
                    }
                    offset += size;
                }
                return null;
            };

            const moov = findBox(buffer, 0, buffer.length, 'moov');
            if (!moov) throw new Error('MP4 moov box not found');
            const mvhd = findBox(buffer, moov.start, moov.end, 'mvhd');
            if (!mvhd) throw new Error('MP4 mvhd box not found');

            const version = buffer[mvhd.start];
            let timescale = 0;
            let duration = 0;
            if (version === 0 && mvhd.start + 20 <= mvhd.end) {
                timescale = buffer.readUInt32BE(mvhd.start + 12);
                duration = buffer.readUInt32BE(mvhd.start + 16);
            } else if (version === 1 && mvhd.start + 32 <= mvhd.end) {
                timescale = buffer.readUInt32BE(mvhd.start + 20);
                duration = Number(buffer.readBigUInt64BE(mvhd.start + 24));
            } else {
                throw new Error('Unsupported mvhd box');
            }

            return timescale > 0 ? Math.round(duration / timescale) : 0;
        } catch (error) {
            if (silent) return 0;
            throw error;
        }
    }
    static async getMp4Preview(buffer, { time = 0, result = 'buffer', width = 300, height = 300, silent = true } = {}) {
        const empty = result === 'base64' ? '' : Buffer.alloc(0);
        if (!Buffer.isBuffer(buffer) || !buffer.length) {
            if (silent) return empty;
            throw new Error('Invalid MP4 buffer');
        }
        const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const tmpIn = path.join(os.tmpdir(), `mp4prev-${id}.mp4`);
        const tmpOut = path.join(os.tmpdir(), `mp4prev-${id}.jpg`);
        try {
            await fs.writeFile(tmpIn, buffer);
            await execFileAsync(
                'ffmpeg',
                ['-y', '-ss', String(Math.max(0, Number(time) || 0)), '-i', tmpIn, '-vframes', '1', '-f', 'image2', '-q:v', '2', tmpOut],
                { timeout: 15000 }
            );
            let frame = await fs.readFile(tmpOut);
            if (width && height) {
                frame = await Toolkit.resize(frame, width, height);
            }
            return result === 'base64' ? frame.toString('base64') : frame;
        } catch (error) {
            if (silent) return empty;
            throw error;
        } finally {
            await fs.unlink(tmpIn).catch(() => {});
            await fs.unlink(tmpOut).catch(() => {});
        }
    }
    static stringifyEscaped(obj) {
        return JSON.stringify(obj).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    }
    static parseDomain(url) {
        return parseDomain(url);
    }
    static getSelfJid(sock) {
        return jidNormalizedUser(sock?.authState?.creds?.me?.id || sock?.user?.id || '');
    }
    static safeAttach(sock, name, fn) {
        if (sock[name] === undefined) {
            sock[name] = fn;
        }
    }
    static async relayInteractive(client, msg, { additionalNodes = [], ...options } = {}) {
        await client.relayMessage(msg.key.remoteJid, msg.message, {
            messageId: msg.key.id,
            additionalNodes: [
                {
                    tag: 'biz',
                    attrs: {},
                    content: [
                        {
                            tag: 'interactive',
                            attrs: { type: 'native_flow', v: '1' },
                            content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
                        },
                    ],
                },
                ...additionalNodes,
            ],
            ...options,
        });
        return msg;
    }
}
export default {
    extractIE,
    waitAllPromises,
    BaseBuilder,
    Toolkit,
    AIRichError,
    ItemNotFoundError,
    DuplicateIdError,
    InvalidTargetError,
    ContentValidationError
};
