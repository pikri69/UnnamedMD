import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
    generateWAMessageFromContent,
    generateMessageIDV2,
    prepareWAMessageMedia,
} from '@whiskeysockets/baileys';
import __mod1__ from './toolkit.js';

const {
    extractIE,
    waitAllPromises,
    BaseBuilder,
    Toolkit,
    AIRichError,
    ItemNotFoundError,
    DuplicateIdError,
    InvalidTargetError,
    ContentValidationError,
} = __mod1__;

const VERSION = '4.8';

function parseSourceDomain(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, '') || url;
    } catch {
        return url;
    }
}

function formatSearchSourceV2(src) {
    if (typeof src === 'string') {
        const domain = parseSourceDomain(src);
        return {
            source_type: 'THIRD_PARTY',
            source_display_name: domain,
            source_subtitle: domain,
            source_url: src,
        };
    }
    const url = src.source_url ?? src.url ?? '';
    const domain = parseSourceDomain(url);
    const title = src.source_display_name ?? src.title ?? domain;
    const subtitle = src.source_subtitle ?? src.subtitle ?? src.display_name ?? domain;
    const rawFav = src.favicon ?? src.icon;
    const favicon = rawFav
        ? typeof rawFav === 'object' && rawFav.url
            ? { url: rawFav.url, width: rawFav.width ?? 80, height: rawFav.height ?? 80 }
            : typeof rawFav === 'string'
            ? { url: rawFav, width: 80, height: 80 }
            : undefined
        : undefined;

    return {
        source_type: src.source_type ?? 'THIRD_PARTY',
        source_display_name: title,
        source_subtitle: subtitle,
        source_url: url,
        ...(favicon ? { favicon } : {}),
    };
}

function formatStepSource(source) {
    if (typeof source === 'string') {
        return { __typename: 'GenAIStepWebLinkSource', url: source, title: source, favicon_url: '' };
    }
    return {
        __typename: 'GenAIStepWebLinkSource',
        url: source.url ?? '',
        title: source.title ?? '',
        favicon_url: source.favicon_url ?? source.favicon ?? source.icon ?? '',
    };
}

function formatStepImage(img, fallback = {}) {
    if (typeof img === 'string' || Buffer.isBuffer(img)) {
        const mime = fallback.mime_type ?? 'image/jpeg';
        return {
            __typename: 'GenAIImagePrimitive',
            asset_query_status: 'FETCHED',
            preview_image: {
                url: img,
                mime_type: mime,
                width: fallback.width ?? 800,
                height: fallback.height ?? 450,
            },
            full_image: {
                url: img,
                mime_type: mime,
                width: fallback.full_width ?? 1600,
                height: fallback.full_height ?? 900,
            },
            source: {
                source_type: 'IMAGE_GEN',
                source_display_name: fallback.source_display_name ?? 'image.jpg',
            },
        };
    }
    const url = img.url ?? img.image ?? '';
    const mime = img.mime_type ?? 'image/jpeg';
    return {
        __typename: 'GenAIImagePrimitive',
        asset_query_status: 'FETCHED',
        preview_image: {
            url: img.preview_url ?? img.preview ?? url,
            mime_type: mime,
            width: img.width ?? 800,
            height: img.height ?? 450,
        },
        full_image: {
            url: img.full_url ?? img.full ?? url,
            mime_type: mime,
            width: img.full_width ?? (img.width ? img.width * 2 : 1600),
            height: img.full_height ?? (img.height ? img.height * 2 : 900),
        },
        source: {
            source_type: img.source_type ?? 'IMAGE_GEN',
            source_display_name:
                img.source_display_name ??
                img.source_name ??
                (typeof url === 'string' ? url.split('/').pop() : 'image.jpg'),
        },
    };
}

function buildQuotedContext(quoted, quotedParticipant) {
    if (!quoted) return {};
    return {
        stanzaId: quoted?.key?.id || quoted?.id,
        participant:
            quotedParticipant ||
            quoted?.key?.participant ||
            quoted?.participant ||
            quoted?.key?.remoteJid,
        quotedType: 0,
        quotedMessage: typeof quoted === 'object' && quoted !== null ? (quoted.message ?? quoted) : undefined,
    };
}

class AIRich extends BaseBuilder {
    #client;

    constructor(client, { dynamic = true, unsupportedTypeAlert = true } = {}) {
        if (!client) throw new Error('Socket is required');
        super();
        this.#client = client;

        this._contextInfo = {};
        this._nodes = [];
        this._idIndex = new Map();
        this._unsupportedTypeAlert = Boolean(unsupportedTypeAlert);
        this._dynamic = Boolean(dynamic);
        this._responseId = crypto.randomUUID();
        this._botResponseId = crypto.randomUUID();
        this._lastMessageKey = null;
        this._mediaDetails = [];
        this._pendingMedia = [];

        this._steps = [];
        this._stepIds = new Map();
        this._stepsScreenTitle = 'Thoughts';
        this._stepsTabHeader = 'Steps';

        this._searchSources = [];
        this._sourcesTabHeader = 'Sources';
        this._searchEngine = 'MASE';
    }

    async #uploadMediaMetadata(input, { width, height, mimeType } = {}) {
        let mediaSource;

        if (Buffer.isBuffer(input)) {
            mediaSource = { image: input };
        } else {
            const cookiePath = path.join(process.cwd(), 'cmd', '_cookie.txt');
            const cookie = fs.existsSync(cookiePath) ? fs.readFileSync(cookiePath, 'utf8').trim() : '';

            const res = await fetch(input, {
                headers: {
                    ...(cookie ? { Cookie: cookie } : {}),
                    'User-Agent':
                        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
                },
            });
            if (!res.ok) throw new Error(`Failed to fetch image (${res.status}): ${input}`);

            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('text/html')) {
                throw new Error('Blocked by anti-bot challenge (cookie expired or invalid)');
            }

            mediaSource = { image: Buffer.from(await res.arrayBuffer()) };
        }

        const prepared = await prepareWAMessageMedia(mediaSource, {
            upload: this.#client.waUploadToServer,
        });
        const img = prepared.imageMessage;
        const resolvedMime = img.mimetype || mimeType || 'image/jpeg';

        return {
            url: img.url,
            mimeType: resolvedMime,
            width: width ?? img.width ?? 1024,
            height: height ?? img.height ?? 1024,
            detail: {
                id: crypto.createHash('sha256').update(img.url).digest('hex'),
                previewMedia: {
                    fileSha256: Buffer.from(img.fileSha256).toString('base64'),
                    mediaKey: Buffer.from(img.mediaKey).toString('base64'),
                    fileEncSha256: Buffer.from(img.fileEncSha256).toString('base64'),
                    directPath: img.directPath,
                    mediaKeyTimestamp: String(Date.now()),
                    mimetype: resolvedMime,
                },
            },
        };
    }

    loadFrom(msg) {
        if (!msg) throw new Error('AI Rich message needed');
        const message = msg.message ?? msg;
        const richMsg =
            message?.botForwardedMessage?.message?.richResponseMessage ||
            message?.botForwardedMessage?.richResponseMessage ||
            message?.richResponseMessage;
        if (!richMsg) throw new Error('richResponseMessage not found');

        const botMeta = message?.messageContextInfo?.botMetadata ?? {};
        this._title = botMeta?.messageDisclaimerText ?? '';
        this._contextInfo = structuredClone(richMsg?.contextInfo ?? {});
        this._mediaDetails = Array.isArray(botMeta?.unifiedResponseMutation?.mediaDetailsMetadataList)
            ? structuredClone(botMeta.unifiedResponseMutation.mediaDetailsMetadataList)
            : [];
        this._pendingMedia = [];

        const submessages = Array.isArray(richMsg?.submessages) ? structuredClone(richMsg.submessages) : [];
        let sections = [];
        let steps = [];
        let screenTitle = 'Thoughts';
        let tabHeader = 'Steps';
        let searchSources = [];
        let sourcesTabHeader = 'Sources';
        let searchEngine = 'MASE';

        const encoded = richMsg?.unifiedResponse?.data;
        if (encoded) {
            try {
                const parsed = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
                if (Array.isArray(parsed?.sections)) sections = structuredClone(parsed.sections);
                const screen = parsed?.embedded_screens?.[0];
                if (screen) {
                    screenTitle = screen.title ?? screenTitle;
                    const tabs = screen.content?.[0]?.tabs ?? [];
                    for (const tab of tabs) {
                        if (tab?.id === 'sources') {
                            sourcesTabHeader = tab.tab_header ?? sourcesTabHeader;
                            const prim = tab.sections?.[0]?.view_model?.primitive;
                            if (prim?.__typename === 'GenAISearchResultV2Primitive') {
                                if (Array.isArray(prim.sources)) searchSources = structuredClone(prim.sources);
                                if (prim.search_engine) searchEngine = prim.search_engine;
                            }
                        } else if (tab) {
                            tabHeader = tab.tab_header ?? tabHeader;
                            if (Array.isArray(tab.step_entries)) steps = structuredClone(tab.step_entries);
                        }
                    }
                }
            } catch {}
        }

        this._steps = steps;
        this._stepIds = new Map();
        this._stepsScreenTitle = screenTitle;
        this._stepsTabHeader = tabHeader;
        this._searchSources = searchSources;
        this._sourcesTabHeader = sourcesTabHeader;
        this._searchEngine = searchEngine;

        this._nodes = [];
        this._idIndex = new Map();
        const total = Math.max(sections.length, submessages.length);
        for (let i = 0; i < total; i++) {
            this._nodes.push({
                id: null,
                section: sections[i] ?? null,
                submessage: submessages[i] ?? null,
            });
        }

        this._extraPayload = {};
        for (const [k, v] of Object.entries(message)) {
            if (!['messageContextInfo', 'botForwardedMessage', 'richResponseMessage'].includes(k)) {
                this._extraPayload[k] = structuredClone(v);
            }
        }
        return this;
    }

    setResponseId(id) {
        if (typeof id !== 'string') throw new TypeError('ID must be a string');
        this._responseId = id;
        return this;
    }

    refreshResponseId() {
        this._responseId = crypto.randomUUID();
        return this;
    }

    setBotResponseId(id) {
        if (typeof id !== 'string') throw new TypeError('ID must be a string');
        this._botResponseId = id;
        return this;
    }

    refreshBotResponseId() {
        this._botResponseId = crypto.randomUUID();
        return this;
    }

    createAlert(type) {
        return this._unsupportedTypeAlert
            ? { messageType: 2, messageText: `[ UNSUPPORTED_TYPE - ${type}]` }
            : undefined;
    }

    _getSourceMap() {
        const map = new Map();
        for (const s of this._searchSources) {
            if (s.source_url) {
                map.set(s.source_url, {
                    title: s.source_display_name,
                    subtitle: s.source_subtitle,
                    favicon: s.favicon,
                });
            }
        }
        return map;
    }

    _collectCitations(ieList = []) {
        for (const item of ieList) {
            if (item?.type !== 'citation' || !item.ie?.url) continue;
            this.addSearchSource({
                url: item.ie.url,
                title: item.ie.title,
                subtitle: item.ie.display_name,
                favicon: item.ie.favicon,
            });
        }
    }

    addText(text, { hyperlink = true, citation = true, latex = true, autoSources = true, id, replace, insertAt } = {}) {
        if (typeof text !== 'string') throw new TypeError('Text must be a string');
        const extracted = extractIE(text, { hyperlink, citation, latex, sourceMap: this._getSourceMap() });
        if (autoSources && citation) this._collectCitations(extracted.ie);
        const section = AIRich.newLayout('Single', {
            text: extracted.text,
            ...(extracted.inline_entities.length ? { inline_entities: extracted.inline_entities } : {}),
            __typename: 'GenAIMarkdownTextUXPrimitive',
        });
        return this._addContent(section, [{ messageType: 2, messageText: text }], { id, replace, insertAt });
    }

    addFOAText(text, { id, replace, insertAt } = {}) {
        if (typeof text !== 'string') throw new TypeError('Text must be a string');
        const section = AIRich.newLayout('Single', { text, __typename: 'FOATextPrimitive' });
        return this._addContent(section, [{ messageType: 2, messageText: text }], { id, replace, insertAt });
    }

    addCode(language, code, { id, replace, insertAt } = {}) {
        if (typeof language !== 'string' || typeof code !== 'string') {
            throw new TypeError('Language and code must be a string');
        }
        const meta = AIRich.tokenizer(code, language);
        const section = AIRich.newLayout('Single', {
            language,
            code_blocks: meta.unified_codeBlock,
            __typename: 'GenAICodeUXPrimitive',
        });
        const submessage = [{ messageType: 5, codeMetadata: { codeLanguage: language, codeBlocks: meta.codeBlock } }];
        return this._addContent(section, submessage, { id, replace, insertAt });
    }

    addTable(table, { hyperlink = true, citation = true, latex = true, autoSources = true, id, replace, insertAt } = {}) {
        if (!Array.isArray(table)) throw new TypeError('Table must be an array');
        const meta = AIRich.toTableMetadata(table, { hyperlink, citation, latex, sourceMap: this._getSourceMap() });
        if (autoSources && citation && meta.ie?.length) this._collectCitations(meta.ie);
        const section = AIRich.newLayout('Single', { rows: meta.unified_rows, __typename: 'GenATableUXPrimitive' });
        return this._addContent(section, [{ messageType: 4, tableMetadata: { title: meta.title, rows: meta.rows } }], {
            id,
            replace,
            insertAt,
        });
    }

    addSource(sources = [], { id, replace, insertAt } = {}) {
        if (!Array.isArray(sources)) throw new TypeError('Sources must be an array');
        const allStrings = sources.every((s) => typeof s === 'string');
        const allArrays = sources.every((s) => Array.isArray(s) && s.every((v) => typeof v === 'string'));
        const allObjects = sources.every((s) => s && typeof s === 'object' && !Array.isArray(s));
        if (!allStrings && !allArrays && !allObjects) {
            throw new TypeError('Sources must be strings, arrays of strings, or objects');
        }
        const list = allStrings ? [sources] : sources;
        const formatted = list.map((src) => {
            const [icon, url, title, subtitle] = Array.isArray(src)
                ? src
                : [src.favicon ?? src.icon ?? '', src.url ?? '', src.title ?? '', src.subtitle ?? ''];
            return {
                source_type: 'THIRD_PARTY',
                source_display_name: title,
                source_subtitle: subtitle,
                source_url: url,
                favicon: {
                    url: Toolkit.resolveMedia(this.#client, icon, 'image'),
                    mime_type: 'image/jpeg',
                    width: 16,
                    height: 16,
                },
            };
        });
        const section = AIRich.newLayout('Single', { sources: formatted, __typename: 'GenAISearchResultPrimitive' });
        return this._addContent(section, this.createAlert('GenAISearchResultPrimitive'), { id, replace, insertAt });
    }

    setSourcesTabHeader(header) {
        if (typeof header !== 'string') throw new TypeError('Header must be a string');
        this._sourcesTabHeader = header;
        return this;
    }

    setSearchEngine(engine) {
        if (typeof engine !== 'string') throw new TypeError('Search engine must be a string');
        this._searchEngine = engine;
        return this;
    }

    clearSearchSources() {
        this._searchSources = [];
        return this;
    }

    get searchSources() {
        return this._searchSources.slice();
    }

    addSearchSource(source) {
        if (!source || (typeof source !== 'string' && typeof source !== 'object') || Array.isArray(source)) {
            throw new TypeError('Source must be a URL string or an object');
        }
        const formatted = formatSearchSourceV2(source);
        if (!formatted.source_url) throw new ContentValidationError('Source URL is required');

        const existingIdx = this._searchSources.findIndex((s) => s.source_url === formatted.source_url);
        if (existingIdx !== -1) {
            const prev = this._searchSources[existingIdx];
            const prevDomain = parseSourceDomain(prev.source_url);
            this._searchSources[existingIdx] = {
                ...prev,
                source_display_name:
                    formatted.source_display_name !== prevDomain ? formatted.source_display_name : prev.source_display_name,
                source_subtitle:
                    formatted.source_subtitle !== prevDomain ? formatted.source_subtitle : prev.source_subtitle,
                ...(formatted.favicon ? { favicon: formatted.favicon } : prev.favicon ? { favicon: prev.favicon } : {}),
            };
        } else {
            this._searchSources.push(formatted);
        }
        return this;
    }

    addSearchSources(sources = []) {
        if (!Array.isArray(sources)) throw new TypeError('Sources must be an array');
        for (const src of sources) this.addSearchSource(src);
        return this;
    }

    addReels(reelsItems = [], { id, replace, insertAt } = {}) {
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        if (!isObj(reelsItems) && !(Array.isArray(reelsItems) && reelsItems.every(isObj))) {
            throw new TypeError('Reels items must be an object or array of objects');
        }
        const items = (Array.isArray(reelsItems) ? reelsItems : [reelsItems]).map((item) => ({
            ...item,
            _avatar: Toolkit.resolveMedia(
                this.#client,
                item.profileIconUrl ?? item.profile_url ?? item.profile ?? '',
                'image'
            ),
            _thumb: Toolkit.resolveMedia(this.#client, item.thumbnailUrl ?? item.thumbnail ?? '', 'image'),
        }));
        const section = AIRich.newLayout(
            'HScroll',
            items.map((item) => ({
                reels_url: item.videoUrl ?? item.url ?? '',
                thumbnail_url: item._thumb,
                creator: item.username ?? item.title ?? '',
                avatar_url: item._avatar,
                reels_title: item.reels_title ?? item.title ?? '',
                likes_count: item.likes_count ?? item.like ?? 0,
                shares_count: item.shares_count ?? item.share ?? 0,
                view_count: item.view_count ?? item.view ?? 0,
                reel_source: item.reel_source ?? item.source ?? 'IG',
                is_verified: Boolean(item.is_verified || item.verified),
                __typename: 'GenAIReelPrimitive',
            }))
        );
        const submessage = [
            {
                messageType: 9,
                contentItemsMetadata: {
                    contentType: 1,
                    itemsMetadata: items.map((item) => ({
                        reelItem: {
                            title: item.username ?? '',
                            profileIconUrl: item._avatar,
                            thumbnailUrl: item._thumb,
                            videoUrl: item.videoUrl ?? item.url ?? '',
                        },
                    })),
                },
            },
        ];
        return this._addContent(section, submessage, { id, replace, insertAt });
    }

    addImage(
        imageUrl,
        {
            width,
            height,
            mimeType,
            imagineType = 'IMAGINE',
            status = 'READY',
            update_text,
            resolveUrl = true,
            id,
            replace,
            insertAt,
        } = {}
    ) {
        const isValid = (v) => typeof v === 'string' || Buffer.isBuffer(v);
        if (!isValid(imageUrl) && !(Array.isArray(imageUrl) && imageUrl.length && imageUrl.every(isValid))) {
            throw new TypeError('imageUrl must be string | buffer | array of string/buffer');
        }
        const inputs = Array.isArray(imageUrl) ? imageUrl : [imageUrl];
        const sections = [];
        const imageUrls = [];

        for (const src of inputs) {
            if (!resolveUrl && typeof src === 'string') {
                const resolvedMime = mimeType || 'image/jpeg';
                const w = width ?? 1024;
                const h = height ?? 1024;
                sections.push(
                    AIRich.newLayout('Single', {
                        media: { url: src, mime_type: resolvedMime, width: w, height: h },
                        imagine_type: imagineType,
                        status: update_text !== undefined ? { status, update_text } : { status },
                        __typename: 'GenAIImaginePrimitive',
                    })
                );
                imageUrls.push({ imagePreviewUrl: src, imageHighResUrl: src, sourceUrl: src });
                continue;
            }

            const mediaObj = {
                url: '',
                mime_type: mimeType || 'image/jpeg',
                width: width ?? 1024,
                height: height ?? 1024,
            };
            const urlEntry = {
                imagePreviewUrl: '',
                imageHighResUrl: '',
                sourceUrl: '',
            };

            const task = this.#uploadMediaMetadata(src, { width, height, mimeType }).then((res) => {
                mediaObj.url = res.url;
                mediaObj.mime_type = res.mimeType;
                mediaObj.width = res.width;
                mediaObj.height = res.height;
                urlEntry.imagePreviewUrl = res.url;
                urlEntry.imageHighResUrl = res.url;
                urlEntry.sourceUrl = res.url;
                return res.detail;
            });

            this._pendingMedia.push(task);
            sections.push(
                AIRich.newLayout('Single', {
                    media: mediaObj,
                    imagine_type: imagineType,
                    status: update_text !== undefined ? { status, update_text } : { status },
                    __typename: 'GenAIImaginePrimitive',
                })
            );
            imageUrls.push(urlEntry);
        }

        const submessage = {
            messageType: 1,
            gridImageMetadata: {
                gridImageUrl: imageUrls[0],
                imageUrls,
            },
        };
        if (id && sections.length !== 1) throw new Error('Cannot assign one id to multiple image sections');
        return this._addContent(sections, submessage, { id, replace, insertAt });
    }

    addRichImage(
        image,
        {
            preview,
            full,
            mimeType,
            width,
            height,
            fullWidth,
            fullHeight,
            sourceType = 'IMAGE_GEN',
            sourceName,
            resolveUrl = true,
            layout,
            id,
            replace,
            insertAt,
        } = {}
    ) {
        const isValid = (v) =>
            typeof v === 'string' ||
            Buffer.isBuffer(v) ||
            (v &&
                typeof v === 'object' &&
                !Array.isArray(v) &&
                Boolean(v.url || v.image || v.preview || v.preview_url || v.full || v.full_url));

        if (!isValid(image) && !(Array.isArray(image) && image.length && image.every(isValid))) {
            throw new TypeError('image must be string | buffer | object | array');
        }

        const isArray = Array.isArray(image);
        const items = isArray ? image : [image];

        const primitives = items.map((item) => {
            const isObj = item && typeof item === 'object' && !Buffer.isBuffer(item);
            const rawPreview = isObj ? (item.preview ?? item.preview_url ?? item.url ?? item.image) : (preview ?? item);
            const rawFull = isObj ? (item.full ?? item.full_url ?? item.url ?? item.image ?? rawPreview) : (full ?? item);

            const itemMime = (isObj ? (item.mimeType ?? item.mime_type) : null) ?? mimeType;
            const pW = (isObj ? item.width : null) ?? width;
            const pH = (isObj ? item.height : null) ?? height;
            const fW = (isObj ? (item.fullWidth ?? item.full_width) : null) ?? fullWidth;
            const fH = (isObj ? (item.fullHeight ?? item.full_height) : null) ?? fullHeight;
            const shouldResolve = isObj && item.resolveUrl !== undefined ? item.resolveUrl : resolveUrl;

            const name =
                (isObj ? (item.source_display_name ?? item.source_name ?? item.sourceName) : null) ??
                sourceName ??
                (typeof rawFull === 'string' ? rawFull.split('/').pop().split('?')[0] : 'image.jpg');

            if (!shouldResolve && typeof rawPreview === 'string' && typeof rawFull === 'string') {
                return {
                    __typename: 'GenAIImagePrimitive',
                    asset_query_status: 'FETCHED',
                    preview_image: {
                        url: rawPreview,
                        mime_type: itemMime || 'image/jpeg',
                        width: pW ?? 800,
                        height: pH ?? 450,
                    },
                    full_image: {
                        url: rawFull,
                        mime_type: itemMime || 'image/jpeg',
                        width: fW ?? 1600,
                        height: fH ?? 900,
                    },
                    source: {
                        source_type: (isObj ? item.source_type : null) ?? sourceType,
                        source_display_name: name || 'image.jpg',
                    },
                };
            }

            const previewObj = {
                url: '',
                mime_type: itemMime || 'image/jpeg',
                width: pW ?? 800,
                height: pH ?? 450,
            };
            const fullObj = {
                url: '',
                mime_type: itemMime || 'image/jpeg',
                width: fW ?? 1600,
                height: fH ?? 900,
            };

            const prevTask = this.#uploadMediaMetadata(rawPreview, { width: pW, height: pH, mimeType: itemMime }).then(
                (res) => {
                    previewObj.url = res.url;
                    previewObj.mime_type = res.mimeType;
                    previewObj.width = res.width;
                    previewObj.height = res.height;
                    if (rawFull === rawPreview) {
                        fullObj.url = res.url;
                        fullObj.mime_type = res.mimeType;
                        fullObj.width = fW ?? res.width;
                        fullObj.height = fH ?? res.height;
                    }
                    return res.detail;
                }
            );
            this._pendingMedia.push(prevTask);

            if (rawFull !== rawPreview) {
                const fullTask = this.#uploadMediaMetadata(rawFull, {
                    width: fW,
                    height: fH,
                    mimeType: itemMime,
                }).then((res) => {
                    fullObj.url = res.url;
                    fullObj.mime_type = res.mimeType;
                    fullObj.width = res.width;
                    fullObj.height = res.height;
                    return res.detail;
                });
                this._pendingMedia.push(fullTask);
            }

            return {
                __typename: 'GenAIImagePrimitive',
                asset_query_status: 'FETCHED',
                preview_image: previewObj,
                full_image: fullObj,
                source: {
                    source_type: (isObj ? item.source_type : null) ?? sourceType,
                    source_display_name: name || 'image.jpg',
                },
            };
        });

        const section = AIRich.newLayout(
            layout ?? (isArray ? 'HScroll' : 'Single'),
            isArray ? primitives : primitives[0]
        );
        return this._addContent(section, this.createAlert('GenAIImagePrimitive'), { id, replace, insertAt });
    }

    addVideo(videoUrl, { autoFill = true, status = 'READY', estimatedTime, id, replace, insertAt } = {}) {
        const isObjVideo = (v) => v && typeof v === 'object' && !Array.isArray(v) && Boolean(v.url);
        const isValid = (v) => typeof v === 'string' || Buffer.isBuffer(v) || isObjVideo(v);
        if (!isValid(videoUrl) && !(Array.isArray(videoUrl) && videoUrl.length && videoUrl.every(isValid))) {
            throw new TypeError('videoUrl must be string | buffer | object | array');
        }

        const items = Array.isArray(videoUrl) ? videoUrl : [videoUrl];
        const alert = this.createAlert('GenAIImaginePrimitive (ANIMATE)');
        const sections = items.map((item) => {
            const isObj = isObjVideo(item);
            const rawSource = isObj ? (item.url ?? '') : item;
            const url = Toolkit.resolveMedia(this.#client, rawSource, 'video');

            const needFileLength = !(isObj && item.file_length != null);
            const needDuration = !(isObj && item.duration != null);
            const needThumb = !(isObj && item.thumbnail);

            const bufTask =
                autoFill && (needFileLength || needDuration || needThumb)
                    ? Buffer.isBuffer(rawSource)
                        ? Promise.resolve(rawSource)
                        : Promise.resolve(url).then((u) => (u ? Toolkit.fetchBuffer(u) : Buffer.alloc(0)))
                    : null;

            const fileLength = !needFileLength
                ? item.file_length
                : autoFill
                ? bufTask.then((b) => b?.length ?? 0)
                : 0;
            const duration = !needDuration
                ? item.duration
                : autoFill
                ? bufTask.then((b) => Toolkit.getMp4Duration(b, { silent: true }))
                : 0;
            const thumb = !needThumb
                ? Toolkit.resolveMedia(this.#client, item.thumbnail, 'image', {
                      result: 'base64',
                      resize: true,
                      width: 300,
                      height: 300,
                  })
                : autoFill
                ? bufTask.then((b) => Toolkit.getMp4Preview(b, { time: 0, result: 'base64' }))
                : null;

            return AIRich.newLayout('Single', {
                media: {
                    url,
                    mime_type: isObj ? (item.mime_type ?? 'video/mp4') : 'video/mp4',
                    file_length: fileLength,
                    duration,
                },
                imagine_type: 'ANIMATE',
                status: {
                    status,
                    estimated_completion_time:
                        estimatedTime != null ? Math.floor((Date.now() + estimatedTime) / 1000) : undefined,
                },
                thumbnail: { raw_media: thumb },
                __typename: 'GenAIImaginePrimitive',
            });
        });

        return this._addContent(sections, alert, { id, replace, insertAt });
    }

    addProduct(data = {}, { id, replace, insertAt } = {}) {
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        if (!isObj(data) && !(Array.isArray(data) && data.every(isObj))) {
            throw new TypeError('Product items must be an object or array of objects');
        }
        const items = (Array.isArray(data) ? data : [data]).map((item) => ({
            title: item.title,
            brand: item.brand,
            price: item.price,
            sale_price: item.sale_price,
            product_url: item.product_url ?? item.url,
            image: { url: Toolkit.resolveMedia(this.#client, item.image_url ?? item.image, 'image') },
            additional_images: [{ url: Toolkit.resolveMedia(this.#client, item.icon_url ?? item.icon, 'image') }],
            __typename: 'GenAIProductItemCardPrimitive',
        }));
        const section = AIRich.newLayout(Array.isArray(data) ? 'HScroll' : 'Single', Array.isArray(data) ? items : items[0]);
        return this._addContent(section, this.createAlert('GenAIProductItemCardPrimitive'), { id, replace, insertAt });
    }

    addPost(data = {}, { id, replace, insertAt } = {}) {
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        if (!isObj(data) && !(Array.isArray(data) && data.every(isObj))) {
            throw new TypeError('Post items must be an object or array of objects');
        }
        const posts = Array.isArray(data) ? data : [data];
        const primitives = posts.map((p) => ({
            title: p.title ?? '',
            subtitle: p.subtitle ?? '',
            username: p.username ?? '',
            profile_picture_url: Toolkit.resolveMedia(
                this.#client,
                p.profile_picture_url ?? p.profile_url ?? p.profile ?? '',
                'image'
            ),
            is_verified: Boolean(p.is_verified || p.verified),
            thumbnail_url: Toolkit.resolveMedia(this.#client, p.thumbnail_url ?? p.thumbnail ?? '', 'image'),
            post_caption: p.post_caption ?? p.caption ?? '',
            likes_count: p.likes_count ?? p.like ?? 0,
            comments_count: p.comments_count ?? p.comment ?? 0,
            shares_count: p.shares_count ?? p.share ?? 0,
            post_url: p.post_url ?? p.url ?? '',
            post_deeplink: p.post_deeplink ?? p.deeplink ?? '',
            source_app: p.source_app || p.source || 'INSTAGRAM',
            footer_label: p.footer_label ?? p.footer ?? '',
            footer_icon: Toolkit.resolveMedia(this.#client, p.footer_icon ?? p.icon ?? '', 'image'),
            is_carousel: posts.length > 1,
            orientation: p.orientation ?? 'LANDSCAPE',
            post_type: p.post_type ?? 'VIDEO',
            __typename: 'GenAIPostPrimitive',
        }));
        return this._addContent(AIRich.newLayout('HScroll', primitives), this.createAlert('GenAIPostPrimitive'), {
            id,
            replace,
            insertAt,
        });
    }

    addMetadata(text, { id, replace, insertAt } = {}) {
        if (typeof text !== 'string') throw new TypeError('Text must be a string');
        const section = AIRich.newLayout('Single', { text, __typename: 'GenAIMetadataTextPrimitive' });
        return this._addContent(section, { messageType: 2, messageText: text }, { id, replace, insertAt });
    }

    addTip(text, { id, replace, insertAt } = {}) {
        if (typeof text !== 'string') throw new TypeError('Text must be a string');
        const section = AIRich.newLayout('Single', {
            text: `ⓘ ${text}`,
            __typename: 'GenAIMetadataTextPrimitive',
        });
        return this._addContent(section, { messageType: 2, messageText: text }, { id, replace, insertAt });
    }

    addProgress({ title = '', in_progress = true, icon = 'THINKING', id, replace, insertAt } = {}) {
        if (typeof title !== 'string' || typeof icon !== 'string') {
            throw new TypeError('title and icon must be strings');
        }
        const section = AIRich.newLayout('Single', {
            __typename: 'GenAIBotProgressStatusPrimitive',
            title,
            is_in_progress: Boolean(in_progress),
            icon,
        });
        return this._addContent(section, undefined, { id, replace, insertAt });
    }

    addWidget(data, { layout, id, replace, insertAt, ...options } = {}) {
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        if (!isObj(data) && !(Array.isArray(data) && data.every(isObj))) {
            throw new TypeError('Widget must be an object or array of objects');
        }
        const isArray = Array.isArray(data);
        const widgets = (isArray ? data : [data]).map((item) => ({
            __typename: 'GenAI3PExtWidgetPrimitive',
            header: {
                __typename: 'GenAI3PExtWidgetStandardHeader',
                title: item.title ?? '',
                ...(item.header ?? {}),
            },
            body: {
                __typename: 'GenAI3PExtCalendarEventList',
                sections: item.sections ?? [],
                ctas: (item.actions ?? item.ctas ?? []).map((act) => ({
                    __typename: 'GenAI3PExtWidgetCTA',
                    label: act.label ?? '',
                    state: act.state ?? 'PENDING',
                    kind: act.kind ?? 'OTHER',
                    tool_call_id: act.tool_call_id ?? act.id ?? '',
                    ...(act.toast
                        ? {
                              toast: {
                                  __typename: 'GenAI3PExtWidgetToast',
                                  label:
                                      typeof act.toast === 'string'
                                          ? act.toast
                                          : (act.toast.label ?? act.label ?? ''),
                              },
                          }
                        : {}),
                })),
                ...(item.body ?? {}),
            },
        }));
        const section = AIRich.newLayout(
            layout ?? (isArray ? 'HScroll' : 'Single'),
            isArray ? widgets : widgets[0],
            options
        );
        return this._addContent(section, this.createAlert('GenAI3PExtWidgetStandardHeader'), { id, replace, insertAt });
    }

    addFooterAction(data, { layout, id, replace, insertAt, ...options } = {}) {
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        if (!isObj(data) && !(Array.isArray(data) && data.every(isObj))) {
            throw new TypeError('Footer action must be an object or array of objects');
        }
        const isArray = Array.isArray(data);
        const actions = (isArray ? data : [data]).map((item) => ({
            __typename: 'GenAIFooterActionPrimitive',
            cta_text: item.text ?? item.cta_text ?? '',
            cta_type: item.type ?? item.cta_type ?? 'OPEN_URL',
            cta_url: item.url ?? item.cta_url ?? '',
        }));
        const section = AIRich.newLayout(
            layout ?? (isArray ? 'HScroll' : 'Single'),
            isArray ? actions : actions[0],
            options
        );
        return this._addContent(section, this.createAlert('GenAIFooterActionPrimitive'), { id, replace, insertAt });
    }

    addSuggest(suggestion, { scroll = true, layout, id, replace, insertAt } = {}) {
        const isStr = typeof suggestion === 'string';
        if (!isStr && !(Array.isArray(suggestion) && suggestion.every((v) => typeof v === 'string'))) {
            throw new TypeError('Suggestion must be a string or array of strings');
        }
        const pills = (isStr ? [suggestion] : suggestion).map((text) => ({
            prompt_text: text,
            prompt_type: 'SUGGESTED_PROMPT',
            __typename: 'GenAIFollowUpSuggestionPillPrimitive',
        }));
        const mode = layout ?? (pills.length === 1 ? 'Single' : scroll ? 'HScroll' : 'ActionRow');
        const section = AIRich.newLayout(mode, mode === 'Single' ? pills[0] : pills, {
            __typename: 'GenAIUnifiedResponseSection',
        });
        return this._addContent(section, this.createAlert('GenAIFollowUpSuggestionPillPrimitive'), {
            id,
            replace,
            insertAt,
        });
    }

    addHtml(html, { id, replace, insertAt } = {}) {
        if (typeof html !== 'string') throw new TypeError('HTML must be a string');
        return this.addSection(
            AIRich.newLayout('Single', {
                __typename: 'GenAIaeacdsnwHtmlPrimitive',
                payload: html,
                trusted_sources: [],
            }),
            { id, replace, insertAt }
        );
    }

    addContent(
        {
            html,
            title = 'Dino Runner',
            url = '',
            fileExtension = 'html',
            fileLength,
            pageCount = 1,
            responseId,
            botJid = '718584497008509@bot',
            forwardOrigin = 5,
            forwardScore = 1,
            mediaDetail,
            uploadMedia,
            id,
            replace,
            insertAt,
        } = {}
    ) {
        if (typeof title !== 'string') throw new TypeError('Title must be a string');
        if (typeof url !== 'string') throw new TypeError('URL must be a string');

        if (responseId) {
            if (typeof responseId !== 'string') throw new TypeError('responseId must be a string');
            this._responseId = responseId;
        }

        const primitive = {
            __typename: 'GenAIFileiEnz2PrimitiveEngineEmptyForced',
            title,
            url,
            file_extension: fileExtension,
            file_length:
                Number(fileLength) ||
                (typeof html === 'string' || Buffer.isBuffer(html) ? Buffer.byteLength(html) : 0),
            page_count: Number(pageCount) || 1,
        };

        if (html !== undefined) {
            const buf = Buffer.isBuffer(html) ? html : Buffer.from(String(html), 'utf8');
            const uploader =
                typeof uploadMedia === 'function'
                    ? uploadMedia
                    : typeof this.#client.waUploadToServer === 'function'
                    ? async (buffer) => {
                          const prep = await prepareWAMessageMedia(
                              {
                                  document: buffer,
                                  mimetype: 'text/html',
                                  fileName: `${title || 'content'}.${fileExtension}`,
                              },
                              { upload: this.#client.waUploadToServer }
                          );
                          const doc = prep.documentMessage;
                          return {
                              id: crypto.createHash('sha256').update(buffer).digest('hex'),
                              highResMedia: {
                                  fileSha256: Buffer.from(doc.fileSha256).toString('base64'),
                                  mediaKey: Buffer.from(doc.mediaKey).toString('base64'),
                                  fileEncSha256: Buffer.from(doc.fileEncSha256).toString('base64'),
                                  directPath: doc.directPath,
                                  mediaKeyTimestamp: Number(
                                      doc.mediaKeyTimestamp || Math.floor(Date.now() / 1000)
                                  ),
                                  mimetype: 'text/html',
                              },
                              previewMedia: {
                                  fileSha256: Buffer.from(doc.fileSha256).toString('base64'),
                                  mediaKey: Buffer.from(doc.mediaKey).toString('base64'),
                                  fileEncSha256: Buffer.from(doc.fileEncSha256).toString('base64'),
                                  directPath: doc.directPath,
                                  mediaKeyTimestamp: Number(
                                      doc.mediaKeyTimestamp || Math.floor(Date.now() / 1000)
                                  ),
                                  mimetype: 'text/html',
                              },
                          };
                      }
                    : null;

            if (!uploader) {
                throw new Error('Uploader untuk html tidak tersedia; kirim mediaDetail atau uploadMedia');
            }

            const task = Promise.resolve().then(() => uploader(buf, { title, fileExtension }));
            this._pendingMedia.push(task);
        } else if (mediaDetail && typeof mediaDetail === 'object') {
            this._mediaDetails.push(structuredClone(mediaDetail));
        }

        const section = {
            view_model: {
                __typename: 'GenAISingleLayoutViewModel',
                primitive,
            },
        };

        const submessage = [
            {
                messageType: 1,
                contextInfo: {
                    forwardingScore: 1,
                    isForwarded: true,
                    forwardedAiBotMessageInfo: {
                        botJid,
                    },
                    forwardOrigin,
                    botMessageSharingInfo: {
                        forwardScore,
                    },
                },
            },
        ];

        return this._addContent(section, submessage, { id, replace, insertAt });
    }

    setStepsScreenTitle(title) {
        if (typeof title !== 'string') throw new TypeError('Title must be a string');
        this._stepsScreenTitle = title;
        return this;
    }

    setStepsTabHeader(header) {
        if (typeof header !== 'string') throw new TypeError('Header must be a string');
        this._stepsTabHeader = header;
        return this;
    }

    clearSteps() {
        this._steps = [];
        this._stepIds = new Map();
        return this;
    }

    get steps() {
        return this._steps.slice();
    }

    addStep({ header, body, sources, images, artifacts, id } = {}) {
        if (!header && !body) throw new TypeError('Step requires at least "header" or "body"');
        const entry = { __typename: 'GenAIStepThoughtEntry' };
        if (header) entry.header = String(header);
        if (body) entry.body = String(body);

        const srcList = (Array.isArray(sources) ? sources : sources ? [sources] : []).map(formatStepSource);
        if (srcList.length) entry.sources = srcList;

        const artList = [];
        if (images) {
            for (const img of Array.isArray(images) ? images : [images]) artList.push(formatStepImage(img));
        }
        if (artifacts) {
            for (const a of Array.isArray(artifacts) ? artifacts : [artifacts]) {
                if (!a || typeof a !== 'object') throw new TypeError('Artifact must be an object');
                artList.push(a.__typename ? a : formatStepImage(a));
            }
        }
        if (artList.length) entry.artifacts = artList;

        this._steps.push(entry);
        if (id) {
            if (typeof id !== 'string') throw new TypeError('Step id must be a string');
            if (this._stepIds.has(id)) throw new DuplicateIdError(id);
            this._stepIds.set(id, entry);
        }
        return this;
    }

    addSteps(steps) {
        for (const s of Array.isArray(steps) ? steps : [steps]) this.addStep(s);
        return this;
    }

    _getStepIndex(target) {
        if (typeof target === 'number') {
            if (!Number.isInteger(target) || target < 0 || target >= this._steps.length) {
                throw new InvalidTargetError(`Step index ${target} out of range (0-${this._steps.length - 1})`);
            }
            return target;
        }
        if (typeof target !== 'string' || !target) {
            throw new ContentValidationError('Step target must be number index or string id');
        }
        const entry = this._stepIds.get(target);
        if (!entry) throw new ItemNotFoundError(target, [...this._stepIds.keys()]);
        const idx = this._steps.indexOf(entry);
        if (idx === -1) throw new ItemNotFoundError(target);
        return idx;
    }

    getStep(target) {
        return this._steps[this._getStepIndex(target)];
    }

    updateStep(target, patch = {}) {
        const idx = this._getStepIndex(target);
        const prev = this._steps[idx];
        const next = { __typename: 'GenAIStepThoughtEntry' };

        const h = patch.header !== undefined ? patch.header : prev.header;
        const b = patch.body !== undefined ? patch.body : prev.body;
        if (h) next.header = String(h);
        if (b) next.body = String(b);

        if (patch.sources !== undefined) {
            const list = Array.isArray(patch.sources) ? patch.sources : patch.sources ? [patch.sources] : [];
            if (list.length) next.sources = list.map(formatStepSource);
        } else if (prev.sources) {
            next.sources = prev.sources;
        }

        if (patch.images !== undefined || patch.artifacts !== undefined) {
            const all = [];
            if (patch.images) {
                for (const img of Array.isArray(patch.images) ? patch.images : [patch.images]) {
                    all.push(formatStepImage(img));
                }
            }
            if (patch.artifacts) {
                for (const a of Array.isArray(patch.artifacts) ? patch.artifacts : [patch.artifacts]) {
                    if (!a || typeof a !== 'object') throw new TypeError('Artifact must be an object');
                    all.push(a.__typename ? a : formatStepImage(a));
                }
            }
            if (all.length) next.artifacts = all;
        } else if (prev.artifacts) {
            next.artifacts = prev.artifacts;
        }

        this._steps[idx] = next;
        for (const [id, entry] of this._stepIds) {
            if (entry === prev) {
                this._stepIds.set(id, next);
                break;
            }
        }
        return this;
    }

    deleteStep(target) {
        const idx = this._getStepIndex(target);
        const [removed] = this._steps.splice(idx, 1);
        for (const [id, entry] of this._stepIds) {
            if (entry === removed) {
                this._stepIds.delete(id);
                break;
            }
        }
        return this;
    }

    async build(
        jid,
        {
            bypassDownload = true,
            forwarded = true,
            notification = false,
            includesUnifiedResponse = true,
            includesSubmessages = true,
            quoted,
            quotedParticipant,
            messageId,
            refreshIds,
            ...options
        } = {}
    ) {
        const uploadedDetails = await Promise.all(this._pendingMedia);
        const mediaDetails = [...this._mediaDetails, ...uploadedDetails];
        const unifiedMediaDetails = mediaDetails.length
            ? {
                  unifiedResponseMutation: {
                      mediaDetailsMetadataList: mediaDetails,
                  },
              }
            : {};

        const forwardCtx = forwarded
            ? {
                  forwardingScore: 1,
                  isForwarded: true,
                  forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
                  forwardOrigin: 4,
              }
            : {};
        const notifMeta = notification
            ? {
                  sessionTransparencyMetadata: {
                      disclaimerText: '~ Ahmad tumbuh kembang',
                      hcaId: `hca_${Date.now()}`,
                      sessionTransparencyType: 1,
                  },
              }
            : {};

        const sections = [
            ...(await waitAllPromises(this._sections)),
            ...(this._footer
                ? [AIRich.newLayout('Single', { text: this._footer, __typename: 'GenAIMetadataTextPrimitive' })]
                : []),
        ];

        const shouldRefresh = refreshIds === undefined ? this._dynamic : Boolean(refreshIds);
        if (shouldRefresh) {
            this.refreshResponseId();
            this.refreshBotResponseId();
        }

        const unifiedPayload = {
            __typename: 'GenAIUnifiedResponse',
            response_id: this._responseId,
            sections,
        };
        const embeddedTabs = [];
        if (this._steps.length) {
            embeddedTabs.push({
                __typename: 'FOAUnifiedResponseTab',
                id: 'steps',
                tab_header: this._stepsTabHeader,
                sections: [],
                step_entries: this._steps,
            });
        }
        if (this._searchSources.length) {
            embeddedTabs.push({
                __typename: 'FOAUnifiedResponseTab',
                id: 'sources',
                tab_header: this._sourcesTabHeader,
                sections: [
                    AIRich.newLayout('Single', {
                        __typename: 'GenAISearchResultV2Primitive',
                        sources: this._searchSources,
                        search_engine: this._searchEngine,
                    }),
                ],
            });
        }
        if (embeddedTabs.length) {
            unifiedPayload.embedded_screens = [
                {
                    __typename: 'FOAUnifiedResponseEmbeddedScreen',
                    secondary_screen_id: 1,
                    ...(this._steps.length ? { title: this._stepsScreenTitle } : {}),
                    content: [
                        {
                            __typename: 'FOAEmbeddedScreenContentTabbed',
                            tabs: embeddedTabs,
                        },
                    ],
                },
            ];
        }

        const messageContextInfo = mediaDetails.length
            ? {
                  messageSecret: crypto.randomBytes(32),
                  deviceListMetadata: {},
                  deviceListMetadataVersion: 2,
                  botMetadata: {
                      messageDisclaimerText: this._title,
                      ...notifMeta,
                      ...unifiedMediaDetails,
                      botResponseId: this._botResponseId,
                  },
              }
            : {
                  deviceListMetadata: {},
                  deviceListMetadataVersion: 2,
                  botMetadata: {
                      messageDisclaimerText: this._title,
                      ...notifMeta,
                      verificationMetadata: AIRich.generateVerificationMetadata(),
                      botResponseId: this._botResponseId,
                  },
              };

        return generateWAMessageFromContent(
            jid,
            {
                messageContextInfo,
                ...this._extraPayload,
                botForwardedMessage: {
                    message: {
                        richResponseMessage: {
                            messageType: 1,
                            submessages: includesSubmessages ? await waitAllPromises(this._submessages) : [],
                            unifiedResponse: {
                                data: includesUnifiedResponse
                                    ? Buffer.from(Toolkit.stringifyEscaped(unifiedPayload)).toString('base64')
                                    : '',
                            },
                            contextInfo: {
                                ...forwardCtx,
                                ...buildQuotedContext(quoted, quotedParticipant),
                                ...this._contextInfo,
                            },
                        },
                    },
                },
            },
            { messageId: messageId || generateMessageIDV2(), ...options }
        );
    }

    async buildEdit(targetJid, targetId, { msg, messageId, ...options } = {}) {
        const editedMessage = msg ?? (await this.build(targetJid, { ...options, refreshIds: false })).message;
        if (!editedMessage) throw new Error('buildEdit: msg does not contain botForwardedMessage');
        return generateWAMessageFromContent(
            targetJid,
            {
                botForwardedMessage: {
                    message: {
                        protocolMessage: {
                            key: { remoteJid: targetJid, fromMe: true, id: targetId },
                            type: 14,
                            editedMessage,
                        },
                    },
                },
            },
            { messageId: messageId || generateMessageIDV2(), ...options }
        );
    }

    async sendEdit(jid, id, { msg, messageId, additionalNodes = [], ...options } = {}) {
        const targetJid = jid ?? this._lastMessageKey?.remoteJid;
        const targetId = id ?? this._lastMessageKey?.id;
        if (!targetJid) throw new Error('JID is required');
        if (!targetId) throw new Error('Message id is required');
        const editMsg = await this.buildEdit(targetJid, targetId, {
            msg,
            messageId: messageId || generateMessageIDV2(),
            ...options,
        });
        await this.#client.relayMessage(targetJid, editMsg.message, {
            messageId: editMsg.key.id,
            additionalNodes,
        });
        return editMsg;
    }

    async send(
        jid,
        {
            bypassDownload = true,
            forwarded = true,
            notification = false,
            includesUnifiedResponse = true,
            includesSubmessages = true,
            messageId,
            additionalNodes = [],
            ...options
        } = {}
    ) {
        const msg = await this.build(jid, {
            forwarded,
            notification,
            includesUnifiedResponse,
            includesSubmessages,
            messageId,
            ...options,
        });
        await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
            messageId: msg.key.id,
            additionalNodes,
            ...options,
        });
        const hasMedia = Boolean(msg.message?.messageContextInfo?.botMetadata?.unifiedResponseMutation);
        if (includesUnifiedResponse && bypassDownload && !hasMedia) {
            await this.sendEdit(jid, msg.key.id, { msg: msg.message });
        }
        this._lastMessageKey = msg.key;
    }

    static tokenizer(code, lang = 'javascript') {
        const keywordSets = {
            javascript: new Set([
                'break', 'case', 'catch', 'continue', 'debugger', 'delete', 'do', 'else', 'finally', 'for', 'function',
                'if', 'in', 'instanceof', 'new', 'return', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void',
                'while', 'with', 'true', 'false', 'null', 'undefined', 'class', 'const', 'let', 'super', 'extends',
                'export', 'import', 'yield', 'static', 'constructor', 'async', 'await', 'get', 'set',
            ]),
            typescript: new Set([
                'abstract', 'any', 'as', 'asserts', 'bigint', 'boolean', 'declare', 'enum', 'implements', 'infer',
                'interface', 'is', 'keyof', 'module', 'namespace', 'never', 'readonly', 'require', 'number', 'object',
                'override', 'private', 'protected', 'public', 'satisfies', 'string', 'symbol', 'type', 'unknown',
                'using', 'from', 'break', 'case', 'catch', 'continue', 'do', 'else', 'finally', 'for', 'function',
                'if', 'new', 'return', 'switch', 'this', 'throw', 'try', 'var', 'void', 'while', 'class', 'const',
                'let', 'extends', 'import', 'export', 'async', 'await',
            ]),
            python: new Set([
                'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
                'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
                'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
            ]),
            bash: new Set([
                'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'do', 'done', 'case', 'esac', 'function', 'in',
                'select', 'until', 'break', 'continue', 'return', 'export', 'readonly', 'local', 'declare',
            ]),
        };

        const normalizedLang = (lang || '').toLowerCase();
        if (!normalizedLang || ['txt', 'text', 'plaintext'].includes(normalizedLang)) {
            return {
                codeBlock: [{ codeContent: code, highlightType: 0 }],
                unified_codeBlock: [{ content: code, type: 'DEFAULT' }],
            };
        }

        const typeNames = ['DEFAULT', 'KEYWORD', 'METHOD', 'STR', 'NUMBER', 'COMMENT'];
        const keywords = keywordSets[normalizedLang] || new Set();
        const tokens = [];
        let i = 0;

        const append = (content, highlightType) => {
            if (!content) return;
            const prev = tokens[tokens.length - 1];
            if (prev && prev.highlightType === highlightType) {
                prev.codeContent += content;
            } else {
                tokens.push({ codeContent: content, highlightType });
            }
        };

        while (i < code.length) {
            const ch = code[i];
            if (/\s/.test(ch)) {
                const start = i;
                while (i < code.length && /\s/.test(code[i])) i++;
                append(code.slice(start, i), 0);
            } else if ((ch === '/' && code[i + 1] === '/') || (ch === '#' && ['python', 'bash'].includes(normalizedLang))) {
                const start = i;
                while (i < code.length && code[i] !== '\n') i++;
                append(code.slice(start, i), 5);
            } else if (ch === '"' || ch === "'" || ch === '`') {
                const start = i++;
                while (i < code.length) {
                    if (code[i] === '\\' && i + 1 < code.length) i += 2;
                    else if (code[i] === ch) {
                        i++;
                        break;
                    } else i++;
                }
                append(code.slice(start, i), 3);
            } else if (/[0-9]/.test(ch)) {
                const start = i;
                while (i < code.length && /[0-9._]/.test(code[i])) i++;
                append(code.slice(start, i), 4);
            } else if (/[a-zA-Z_$]/.test(ch)) {
                const start = i;
                while (i < code.length && /[a-zA-Z0-9_$-]/.test(code[i])) i++;
                const word = code.slice(start, i);
                let kind = keywords.has(word) ? 1 : 0;
                if (kind === 0) {
                    let look = i;
                    while (look < code.length && /\s/.test(code[look])) look++;
                    if (code[look] === '(') kind = 2;
                }
                append(word, kind);
            } else {
                append(ch, 0);
                i++;
            }
        }

        return {
            codeBlock: tokens,
            unified_codeBlock: tokens.map((t) => ({ content: t.codeContent, type: typeNames[t.highlightType] })),
        };
    }

    static toTableMetadata(arr, { hyperlink = true, citation = true, latex = true, sourceMap } = {}) {
        if (!Array.isArray(arr) || !arr.length || !arr.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string'))) {
            throw new TypeError('Table must be a nested array of strings');
        }
        const [header, ...rows] = arr;
        const width = Math.max(header.length, ...rows.map((r) => r.length));
        const pad = (r) => [...r, ...Array(width - r.length).fill('')];
        const collectedIe = [];

        const unified_rows = [
            { is_header: true, cells: pad(header) },
            ...rows.map((r) => ({ is_header: false, cells: pad(r) })),
        ].map((row) => {
            const mdCells = row.cells.map((cell) => {
                const ext = extractIE(cell, { hyperlink, citation, latex, sourceMap });
                if (ext.ie?.length) collectedIe.push(...ext.ie);
                return {
                    text: ext.text,
                    ...(ext.inline_entities.length ? { inline_entities: ext.inline_entities } : {}),
                };
            });
            return {
                ...row,
                ...(mdCells.some((c) => c.inline_entities?.length) ? { markdown_cells: mdCells } : {}),
            };
        });

        return {
            title: '',
            rows: unified_rows.map((r) => ({ items: r.cells, ...(r.is_header ? { isHeading: true } : {}) })),
            unified_rows,
            ie: collectedIe,
        };
    }

    static generateVerificationMetadata() {
        return {
            proofs: [
                {
                    version: 1,
                    useCase: 1,
                    signature: crypto.randomBytes(64).toString('base64'),
                    certificateChain: [
                        crypto.randomBytes(684).toString('base64'),
                        crypto.randomBytes(892).toString('base64'),
                    ],
                },
            ],
        };
    }

    static newLayout(name, data, extra = {}) {
        return {
            ...extra,
            view_model: {
                [Array.isArray(data) ? 'primitives' : 'primitive']: data,
                __typename: `GenAI${name}LayoutViewModel`,
            },
        };
    }

    _registerId(node, id) {
        if (!id) return;
        if (typeof id !== 'string') throw new ContentValidationError('Item id must be a string', { id });
        if (this._idIndex.has(id)) throw new DuplicateIdError(id);
        node.id = id;
        this._idIndex.set(id, node);
    }

    _unregisterId(node) {
        if (node?.id && this._idIndex.get(node.id) === node) this._idIndex.delete(node.id);
    }

    hasId(id) {
        return typeof id === 'string' && this._idIndex.has(id);
    }

    getIds() {
        return [...this._idIndex.keys()];
    }

    peek(id) {
        const node = this._idIndex.get(id);
        return node ? { id: node.id, section: node.section, submessage: node.submessage } : null;
    }

    assignId(index, id) {
        if (!Number.isInteger(index) || index < 0 || index >= this._nodes.length) {
            throw new InvalidTargetError(`Node index ${index} out of range (0-${this._nodes.length - 1})`, { index });
        }
        const node = this._nodes[index];
        if (node.id) {
            throw new AIRichError(`Node at index ${index} already has id "${node.id}"`, 'ALREADY_HAS_ID', {
                index,
                id: node.id,
            });
        }
        this._registerId(node, id);
        return this;
    }

    _resolveNodeIndex(target) {
        const [id, offset] = Array.isArray(target) ? [target[0], target[1] ?? 0] : [target, 0];
        if (typeof id !== 'string' || !id || !Number.isInteger(offset)) {
            throw new ContentValidationError('Target must be a non-empty id or [id, offset]', { target });
        }
        const node = this._idIndex.get(id);
        if (!node) throw new ItemNotFoundError(id, this.getIds());
        const baseIndex = this._nodes.indexOf(node);
        const index = baseIndex + offset;
        if (baseIndex === -1 || index < 0 || index >= this._nodes.length) {
            throw new InvalidTargetError(`Target "${id}" resolves out of range`, { id, offset, index });
        }
        return { id, offset, index };
    }

    _addContent(section, submessage, { id, replace, insertAt } = {}) {
        const hasReplace = replace !== undefined && replace !== null && replace !== '';
        const hasInsert = insertAt !== undefined && insertAt !== null && insertAt !== '';
        if (hasReplace && hasInsert) throw new ContentValidationError('replace and insertAt cannot be combined');

        const hasSection = section !== undefined && section !== null;
        const sections = hasSection ? (Array.isArray(section) ? section : [section]) : [];
        const submessages =
            submessage === undefined || submessage === null
                ? []
                : Array.isArray(submessage)
                ? submessage
                : [submessage];

        if (hasSection) {
            if (!sections.length || sections.some((s) => !s || typeof s !== 'object' || Array.isArray(s))) {
                throw new ContentValidationError('Sections must be non-empty plain objects');
            }
            if (id && sections.length !== 1) {
                throw new ContentValidationError('One id can only be assigned to a single node', { id });
            }
            if (submessages.length && submessages.length !== sections.length && submessages.length !== 1) {
                throw new ContentValidationError('Section and submessage count must match');
            }
        } else {
            if (!submessages.length) {
                throw new ContentValidationError('Sections must be non-empty plain objects');
            }
            if (id && submessages.length !== 1) {
                throw new ContentValidationError('One id can only be assigned to a single node', { id });
            }
        }
        if (id && this._idIndex.has(id) && !(hasReplace && this._resolveNodeIndex(replace).id === id)) {
            throw new DuplicateIdError(id);
        }

        const newNodes = hasSection
            ? sections.map((sec, i) => ({
                  id: i === 0 ? (id ?? null) : null,
                  section: sec,
                  submessage: !submessages.length ? undefined : submessages.length === 1 ? submessages[0] : submessages[i],
              }))
            : submessages.map((sub, i) => ({
                  id: i === 0 ? (id ?? null) : null,
                  section: null,
                  submessage: sub,
              }));

        if (hasReplace) {
            if (newNodes.length !== 1) throw new ContentValidationError('replace only supports a single node');
            const { index } = this._resolveNodeIndex(replace);
            const prev = this._nodes[index];
            const next = newNodes[0];
            if (!next.id && prev?.id) next.id = prev.id;
            this._unregisterId(prev);
            this._nodes.splice(index, 1, next);
            if (next.id) this._idIndex.set(next.id, next);
            return this;
        }

        if (hasInsert) {
            const { offset, index } = this._resolveNodeIndex(insertAt);
            const pos = offset < 0 ? index : index + 1;
            this._nodes.splice(pos, 0, ...newNodes);
        } else {
            this._nodes.push(...newNodes);
        }

        for (const node of newNodes) {
            if (node.id) this._idIndex.set(node.id, node);
        }
        return this;
    }

    addSection(section, options = {}) {
        return this._addContent(section, undefined, options);
    }

    addSubmessage(submessage, options = {}) {
        const list = Array.isArray(submessage) ? submessage : [submessage];
        if (!list.length) throw new ContentValidationError('At least one submessage is required');
        return this._addContent(undefined, list, options);
    }

    delete(target) {
        const { index } = this._resolveNodeIndex(target);
        const [removed] = this._nodes.splice(index, 1);
        this._unregisterId(removed);
        return this;
    }

    get _sections() {
        return this._nodes.filter((n) => n.section !== null).map((n) => n.section);
    }

    get _submessages() {
        return this._nodes.filter((n) => n.submessage != null).map((n) => n.submessage);
    }

    get sections() {
        return this._sections;
    }

    get items() {
        return this._sections.flatMap((sec) => {
            const vm = sec?.view_model;
            if (Array.isArray(vm?.primitives)) return vm.primitives;
            return vm?.primitive ? [vm.primitive] : [];
        });
    }

    debug() {
        return {
            steps: this._steps.slice(),
            stepIds: [...this._stepIds.keys()],
            stepsScreenTitle: this._stepsScreenTitle,
            stepsTabHeader: this._stepsTabHeader,
            searchSources: this._searchSources.slice(),
            sourcesTabHeader: this._sourcesTabHeader,
            nodeIds: this.getIds(),
            sections: this._sections,
            responseId: this._responseId,
            botResponseId: this._botResponseId,
        };
    }
}

class List extends BaseBuilder {
    #client;

    constructor(client) {
        if (!client) throw new Error('Socket is required');
        super();
        this.#client = client;
        this._buttonText = 'Pilih Menu';
        this._listType = 1;
        this._sections = [];
    }

    setDescription(description) {
        if (typeof description !== 'string') throw new TypeError('Description must be a string');
        this._body = description;
        return this;
    }

    setButtonText(buttonText) {
        if (typeof buttonText !== 'string') throw new TypeError('Button text must be a string');
        this._buttonText = buttonText;
        return this;
    }

    setListType(listType) {
        if (typeof listType !== 'number') throw new TypeError('List type must be a number');
        this._listType = listType;
        return this;
    }

    addSection(titleOrObj, rows = []) {
        if (titleOrObj && typeof titleOrObj === 'object' && !Array.isArray(titleOrObj)) {
            this._sections.push({
                title: String(titleOrObj.title ?? ''),
                rows: Array.isArray(titleOrObj.rows) ? titleOrObj.rows : [],
            });
            return this;
        }
        this._sections.push({
            title: String(titleOrObj ?? ''),
            rows: Array.isArray(rows) ? rows : [],
        });
        return this;
    }

    setSections(sections = []) {
        if (!Array.isArray(sections)) throw new TypeError('Sections must be an array');
        this._sections = [];
        for (const sec of sections) this.addSection(sec);
        return this;
    }

    addRow(sectionTitleOrRow, row) {
        if (row === undefined && sectionTitleOrRow && typeof sectionTitleOrRow === 'object') {
            if (!this._sections.length) this._sections.push({ title: '', rows: [] });
            this._sections[this._sections.length - 1].rows.push(sectionTitleOrRow);
            return this;
        }
        const title = String(sectionTitleOrRow ?? '');
        let sec = this._sections.find((s) => s.title === title);
        if (!sec) {
            sec = { title, rows: [] };
            this._sections.push(sec);
        }
        if (row && typeof row === 'object') sec.rows.push(row);
        return this;
    }

    clearSections() {
        this._sections = [];
        return this;
    }

    async build(jid, { quoted, quotedParticipant, messageId, ...options } = {}) {
        const contextInfo = { ...buildQuotedContext(quoted, quotedParticipant), ...this._contextInfo };
        return generateWAMessageFromContent(
            jid,
            {
                ...this._extraPayload,
                listMessage: {
                    title: this._title,
                    description: this._body,
                    buttonText: this._buttonText,
                    listType: this._listType,
                    sections: this._sections,
                    footerText: this._footer,
                    ...(Object.keys(contextInfo).length ? { contextInfo } : {}),
                },
            },
            { messageId: messageId || generateMessageIDV2(), ...options }
        );
    }

    async send(jid, { additionalNodes = [], messageId, ...options } = {}) {
        const msg = await this.build(jid, { messageId, ...options });
        await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
            messageId: msg.key.id,
            additionalNodes: [
                {
                    tag: 'biz',
                    attrs: {},
                    content: [{ tag: 'list', attrs: { v: '2', type: 'product_list' } }],
                },
                ...additionalNodes,
            ],
            ...options,
        });
        return msg;
    }
}

class ProductList extends BaseBuilder {
    #client;

    constructor(client) {
        if (!client) throw new Error('Socket is required');
        super();
        this.#client = client;
        this._buttonText = 'Lihat Produk';
        this._listType = 2;
        this._headerImage = null;
        this._productSections = [];
        this._businessOwnerJid = '0@s.whatsapp.net';
    }

    setDescription(description) {
        if (typeof description !== 'string') throw new TypeError('Description must be a string');
        this._body = description;
        return this;
    }

    setButtonText(buttonText) {
        if (typeof buttonText !== 'string') throw new TypeError('Button text must be a string');
        this._buttonText = buttonText;
        return this;
    }

    setBusinessOwnerJid(jid) {
        if (typeof jid !== 'string') throw new TypeError('businessOwnerJid must be a string');
        this._businessOwnerJid = jid;
        return this;
    }

    setHeaderImage(image, { productId = '0', width = 300, height = 300 } = {}) {
        if (image && typeof image === 'object' && !Buffer.isBuffer(image)) {
            this._headerImage = {
                image: image.image ?? image.url ?? null,
                jpegThumbnail: image.jpegThumbnail ?? null,
                productId: String(image.productId ?? productId),
                width: image.width ?? width,
                height: image.height ?? height,
            };
            return this;
        }
        this._headerImage = {
            image,
            jpegThumbnail: null,
            productId: String(productId),
            width,
            height,
        };
        return this;
    }

    addProductSection(titleOrObj, products = []) {
        const toItems = (list) =>
            (Array.isArray(list) ? list : []).map((item) => ({
                productId: String(item && typeof item === 'object' ? (item.productId ?? '0') : (item ?? '0')),
            }));

        if (titleOrObj && typeof titleOrObj === 'object' && !Array.isArray(titleOrObj)) {
            this._productSections.push({
                title: String(titleOrObj.title ?? ''),
                products: toItems(titleOrObj.products),
            });
            return this;
        }
        this._productSections.push({
            title: String(titleOrObj ?? ''),
            products: toItems(products),
        });
        return this;
    }

    setProductSections(sections = []) {
        if (!Array.isArray(sections)) throw new TypeError('Product sections must be an array');
        this._productSections = [];
        for (const sec of sections) this.addProductSection(sec);
        return this;
    }

    clearProductSections() {
        this._productSections = [];
        return this;
    }

    async build(jid, { quoted, quotedParticipant, messageId, ...options } = {}) {
        const contextInfo = { ...buildQuotedContext(quoted, quotedParticipant), ...this._contextInfo };

        let headerImage;
        if (this._headerImage) {
            let jpegThumbnail = Buffer.alloc(0);
            if (this._headerImage.jpegThumbnail) {
                jpegThumbnail = Buffer.isBuffer(this._headerImage.jpegThumbnail)
                    ? this._headerImage.jpegThumbnail
                    : Buffer.from(this._headerImage.jpegThumbnail, 'base64');
            } else if (this._headerImage.image) {
                const raw = Buffer.isBuffer(this._headerImage.image)
                    ? this._headerImage.image
                    : await Toolkit.fetchBuffer(this._headerImage.image);
                if (raw?.length) {
                    jpegThumbnail = await Toolkit.resize(
                        raw,
                        this._headerImage.width ?? 300,
                        this._headerImage.height ?? 300
                    );
                }
            }
            headerImage = {
                jpegThumbnail,
                productId: String(this._headerImage.productId ?? '0'),
            };
        }

        return generateWAMessageFromContent(
            jid,
            {
                ...this._extraPayload,
                listMessage: {
                    title: this._title,
                    description: this._body,
                    buttonText: this._buttonText,
                    listType: this._listType,
                    productListInfo: {
                        ...(headerImage ? { headerImage } : {}),
                        productSections: this._productSections,
                        businessOwnerJid: this._businessOwnerJid,
                    },
                    footerText: this._footer,
                    ...(Object.keys(contextInfo).length ? { contextInfo } : {}),
                },
            },
            { messageId: messageId || generateMessageIDV2(), ...options }
        );
    }

    async send(jid, { additionalNodes = [], messageId, ...options } = {}) {
        const msg = await this.build(jid, { messageId, ...options });
        await this.#client.relayMessage(msg.key.remoteJid, msg.message, {
            messageId: msg.key.id,
            additionalNodes: [
                {
                    tag: 'biz',
                    attrs: {},
                    content: [{ tag: 'list', attrs: { v: '2', type: 'product_list' } }],
                },
                ...additionalNodes,
            ],
            ...options,
        });
        return msg;
    }
}

export { VERSION, AIRich, List, ProductList };
export default { VERSION, AIRich, List, ProductList };
