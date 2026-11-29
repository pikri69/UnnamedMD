import toolkitMod from './toolkit.js';
import buttonv1Mod from './buttonv1.js';
import buttonv2Mod from './buttonv2.js';
import carouselMod from './carousel.js';
import airichMod from './airich.js';
import autoReloadMod from './autoReload.js';
import sPR from './spr.js';
import dmsgMod from './dmsg.js';
import stickerMod from './sticker.js';
import { toAudio, toPTT, toVideo, ffmpeg } from './converter.js';

const { Toolkit, BaseBuilder, AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError } = toolkitMod;
const { Button } = buttonv1Mod;
const { ButtonV2 } = buttonv2Mod;
const { Carousel } = carouselMod;
const { VERSION, AIRich } = airichMod;
const { loadCommands, watchCommands } = autoReloadMod;
const { dmsg, isDeleteReaction, delay } = dmsgMod;
const { sticker, addExif, StickerTypes } = stickerMod;

const sendSecret = async () => {};
const afterRead = async () => {};
afterRead.buildAfterReadContextInfo = () => ({});
afterRead.normalizeContent = (x) => x;

export {
    VERSION, Button, ButtonV2, Carousel, AIRich, Toolkit, BaseBuilder,
    AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError,
    sendSecret, loadCommands, watchCommands, sPR, afterRead, dmsg, isDeleteReaction, delay,
    sticker, addExif, StickerTypes,
    toAudio, toPTT, toVideo, ffmpeg,
};

export default {
    VERSION, Button, ButtonV2, Carousel, AIRich, Toolkit, BaseBuilder,
    AIRichError, ItemNotFoundError, DuplicateIdError, InvalidTargetError, ContentValidationError,
    sendSecret, loadCommands, watchCommands,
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
    dmsg, isDeleteReaction, delay,
    sticker, addExif, StickerTypes,
    toAudio, toPTT, toVideo, ffmpeg,
};
