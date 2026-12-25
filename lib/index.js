import toolkitMod from './toolkit.js';
import buttonv1Mod from './buttonv1.js';
import buttonv2Mod from './buttonv2.js';
import carouselMod from './carousel.js';
import airichMod from './airich.js';
import autoReloadMod from './autoReload.js';
import sPR from './spr.js';
import stickerMod from './sticker.js';
import { toAudio, toPTT, toVideo, ffmpeg } from './converter.js';
import {
    isAlbumMessage,
    getAlbumAssociation,
    createAlbumStore,
    downloadAlbumMedia,
    sendAlbumMessage,
    attachAlbum,
} from './album.js';
import {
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
} from './extra.js';
import {
    normalizeHumanizeConfig,
    makeHumanizer,
} from './humanizer.js';

const { Toolkit, BaseBuilder, AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError } = toolkitMod;
const { Button } = buttonv1Mod;
const { ButtonV2 } = buttonv2Mod;
const { Carousel } = carouselMod;
const { VERSION, AIRich, List, ProductList } = airichMod;
const { loadCommands, watchCommands, loadLibs, stopWatchers, liveLib } = autoReloadMod;
const { sticker, addExif, StickerTypes } = stickerMod;

const sendSecret = async () => {};
const afterRead = async () => {};
afterRead.buildAfterReadContextInfo = () => ({});
afterRead.normalizeContent = (x) => x;

const isDeleteReaction = () => false;
const delay = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

export {
    VERSION, Button, ButtonV2, Carousel, AIRich, List, ProductList, Toolkit, BaseBuilder,
    AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError,
    sendSecret, loadCommands, watchCommands, loadLibs, stopWatchers, liveLib, sPR, afterRead, isDeleteReaction, delay,
    sticker, addExif, StickerTypes,
    toAudio, toPTT, toVideo, ffmpeg,
    isAlbumMessage, getAlbumAssociation, createAlbumStore, downloadAlbumMedia, sendAlbumMessage, attachAlbum,
    sendStatusMentions, sendGroupStory, sendMotion, sendEvent, sendPollResult,
    sendPayment, sendProduct, sendOrder, sendOrderPay, sendStickerPack, sendStickerAnnotation, sendTag, attachExtra,
    normalizeHumanizeConfig, makeHumanizer,
};

export default {
    VERSION, Button, ButtonV2, Carousel, AIRich, List, ProductList, Toolkit, BaseBuilder,
    AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError,
    sendSecret, loadCommands, watchCommands, loadLibs, stopWatchers, liveLib,
    sPR, spr: sPR, sendPrivateRelay: sPR,
    encodeVarint: sPR.encodeVarint,
    generateSigningKeyPair: sPR.generateSigningKeyPair,
    getMessageKey: sPR.getMessageKey,
    deriveReportingTag: sPR.deriveReportingTag,
    encryptGroupMessage: sPR.encryptGroupMessage,
    createSKDM: sPR.createSKDM,
    afterRead,
    buildAfterReadContextInfo: afterRead.buildAfterReadContextInfo,
    normalizeAfterReadContent: afterRead.normalizeContent,
    isDeleteReaction, delay,
    sticker, addExif, StickerTypes,
    toAudio, toPTT, toVideo, ffmpeg,
    isAlbumMessage, getAlbumAssociation, createAlbumStore, downloadAlbumMedia, sendAlbumMessage, attachAlbum,
    sendStatusMentions, sendGroupStory, sendMotion, sendEvent, sendPollResult,
    sendPayment, sendProduct, sendOrder, sendOrderPay, sendStickerPack, sendStickerAnnotation, sendTag, attachExtra,
    normalizeHumanizeConfig, makeHumanizer,
};
