import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { downloadContentFromMessage, proto } from '@whiskeysockets/baileys';
import { toAudio, toPTT } from '../lib/converter.js';

function readVarint(buf, offset) {
  let value = 0;
  let shift = 0;
  while (offset < buf.length) {
    const b = buf[offset++];
    value += (b & 0x7f) * (2 ** shift);
    if ((b & 0x80) === 0) return { value, offset };
    shift += 7;
  }
  return null;
}

function parseProtoFields(buf) {
  const fields = {};
  let offset = 0;
  while (offset < buf.length) {
    const tagRes = readVarint(buf, offset);
    if (!tagRes) break;
    offset = tagRes.offset;

    const fieldNum = Math.floor(tagRes.value / 8);
    const wireType = tagRes.value % 8;

    if (wireType === 0) {
      const v = readVarint(buf, offset);
      if (!v) break;
      offset = v.offset;
    } else if (wireType === 1) {
      if (offset + 8 > buf.length) break;
      offset += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, offset);
      if (!lenRes || offset + lenRes.value > buf.length) break;
      const chunk = buf.subarray(offset, offset + lenRes.value);
      offset += lenRes.value;
      fields[fieldNum] = fields[fieldNum] || [];
      fields[fieldNum].push(chunk);
    } else if (wireType === 5) {
      if (offset + 4 > buf.length) break;
      offset += 4;
    } else {
      break;
    }
  }
  return fields;
}

function extractAudioStickerProto(msgObj) {
  const raw = msgObj?.message || msgObj?.msg || msgObj;
  if (!raw || typeof raw !== 'object') return null;

  const fp =
    raw.futureProofMessage?.message ||
    raw.ephemeralMessage?.message ||
    raw.viewOnceMessage?.message ||
    raw.viewOnceMessageV2?.message ||
    null;

  const f134List = fp?.[134] || raw?.[134];
  if (!Array.isArray(f134List) || !f134List.length) return null;

  try {
    const f134 = parseProtoFields(Buffer.from(f134List[0]));
    const f1 = parseProtoFields(f134[1]?.[0] || Buffer.alloc(0));
    const f26Outer = parseProtoFields(f1[26]?.[0] || Buffer.alloc(0));
    const audioRawBytes = f26Outer[26]?.[0];
    if (!audioRawBytes) return null;

    const audioMsg = proto.Message.AudioMessage.decode(audioRawBytes);
    if (!audioMsg?.url && !audioMsg?.directPath) return null;

    return {
      audioMessage: audioMsg,
      mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
    };
  } catch {
    return null;
  }
}

function runFfmpegExtract(inputBuffer, ext = 'mp4') {
  return new Promise(async (resolve, reject) => {
    const tmpDir = path.join(os.tmpdir(), 'toaudio');
    await fs.mkdir(tmpDir, { recursive: true });
    const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const inFile = path.join(tmpDir, `${id}.${ext}`);
    const outFile = path.join(tmpDir, `${id}.m4a`);

    try {
      await fs.writeFile(inFile, inputBuffer);
      const ff = spawn('ffmpeg', [
        '-y',
        '-i', inFile,
        '-vn',
        '-c:a', 'aac',
        '-b:a', '128k',
        outFile,
      ]);

      let errLog = '';
      ff.stderr.on('data', (d) => (errLog += d.toString()));
      ff.on('error', reject);
      ff.on('close', async (code) => {
        try {
          await fs.unlink(inFile).catch(() => {});
          if (code !== 0) {
            await fs.unlink(outFile).catch(() => {});
            return reject(new Error(errLog.slice(-300) || `FFmpeg exit ${code}`));
          }
          const data = await fs.readFile(outFile);
          await fs.unlink(outFile).catch(() => {});
          resolve(data);
        } catch (e) {
          reject(e);
        }
      });
    } catch (e) {
      await fs.unlink(inFile).catch(() => {});
      await fs.unlink(outFile).catch(() => {});
      reject(e);
    }
  });
}

async function getAudioBuffer(target) {
  if (!target) return null;

  const stickerAudio = extractAudioStickerProto(target);
  if (stickerAudio) {
    const stream = await downloadContentFromMessage(stickerAudio.audioMessage, 'audio');
    let buf = Buffer.alloc(0);
    for await (const chunk of stream) buf = Buffer.concat([buf, chunk]);
    return {
      buffer: buf,
      ext: 'ogg',
      sourceKind: 'audiosticker',
    };
  }

  const mime = target.mime || target.msg?.mimetype || target.msg?.audioMessage?.mimetype || target.msg?.videoMessage?.mimetype || '';
  const isVid = Boolean(target.isVideo || target.type === 'videoMessage' || mime.startsWith('video/'));
  const isAud = Boolean(target.isAudio || target.type === 'audioMessage' || mime.startsWith('audio/'));
  const isPtt = Boolean(target.msg?.ptt || target.msg?.audioMessage?.ptt);

  if (!isVid && !isAud) return null;

  const buf = await target.download().catch(() => null);
  if (!buf?.length) return null;

  const ext = (mime.split('/')[1]?.split(';')[0] || (isVid ? 'mp4' : 'ogg')).replace(/[^a-z0-9]/gi, '') || (isVid ? 'mp4' : 'ogg');

  return {
    buffer: buf,
    ext,
    sourceKind: isVid ? 'video' : (isPtt ? 'ptt' : 'audio'),
  };
}

export default {
  name: 'toaudio',
  aliases: [],
  description: 'Ekstrak audio dari video/audiosticker, ubah audio ke VN, atau ubah VN ke M4A',

  async execute({ m, sock }) {
    const target = m.quoted || m;

    if (target?.type === 'stickerMessage' && !extractAudioStickerProto(target)) {
      return m.reply('Stiker yang di-reply tidak membawa data audio pada quoted message (hanya stickerMessage).');
    }

    const media = await getAudioBuffer(target);

    if (!media?.buffer?.length) {
      return m.reply(
        'Kirim atau balas *video*, *audio*, atau *VN* untuk diproses.\n\n' +
        '• Video → ekstrak audio (.m4a)\n' +
        '• Reply Audio → ubah ke VN (.ogg)\n' +
        '• Reply VN → ubah ke M4A (.m4a)'
      );
    }

    await m.react('⏳');
    const cleanupPaths = [];

    try {
      if (media.sourceKind === 'ptt') {
        const res = await toAudio(media.buffer, media.ext);
        if (res?.filename) cleanupPaths.push(res.filename);
        await sock.sendMessage(
          m.chat,
          {
            audio: res.data,
            mimetype: 'audio/mp4',
            ptt: false,
          },
          { quoted: m }
        );
      } else if (media.sourceKind === 'audio') {
        const res = await toPTT(media.buffer, media.ext);
        if (res?.filename) cleanupPaths.push(res.filename);
        await sock.sendMessage(
          m.chat,
          {
            audio: res.data,
            mimetype: 'audio/ogg; codecs=opus',
            ptt: true,
          },
          { quoted: m }
        );
      } else {
        const extracted = await runFfmpegExtract(media.buffer, media.ext);
        await sock.sendMessage(
          m.chat,
          {
            audio: extracted,
            mimetype: 'audio/mp4',
            ptt: false,
          },
          { quoted: m }
        );
      }

      await m.react('✅');
    } catch (err) {
      console.error('[TOAUDIO ERROR]', err);
      await m.react('❌');
      await m.reply('❌ Gagal memproses audio.');
    } finally {
      for (const p of cleanupPaths) {
        await fs.unlink(p).catch(() => {});
      }
    }
  },
};
