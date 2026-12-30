const __dirname = import.meta.dirname;
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'

async function ffmpeg(buffer, args = [], ext = '', ext2 = '') {
  const tmpDir = path.join(__dirname, '../tmp')
  await fs.promises.mkdir(tmpDir, { recursive: true })
  const tmp = path.join(tmpDir, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`)
  const out = tmp + '.' + ext2
  await fs.promises.writeFile(tmp, buffer)

  try {
    await new Promise((resolve, reject) => {
      spawn('ffmpeg', ['-y', '-i', tmp, ...args, out])
        .on('error', reject)
        .on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))))
    })
    return { data: await fs.promises.readFile(out), filename: out }
  } finally {
    await fs.promises.unlink(tmp).catch(() => {})
    await fs.promises.unlink(out).catch(() => {})
  }
}

/**
 * Convert Audio to Playable WhatsApp Audio
 * @param {Buffer} buffer Audio Buffer
 * @param {String} ext File Extension 
 */
function toPTT(buffer, ext) {
  return ffmpeg(buffer, [
    '-vn',
    '-c:a', 'opus',
    '-strict', '-2',
    '-b:a', '64k',
    '-ar', '48000',
    '-ac', '1',
    '-f', 'ogg'
  ], ext, 'ogg')
}

/**
 * Convert Audio to Playable WhatsApp PTT
 * @param {Buffer} buffer Audio Buffer
 * @param {String} ext File Extension
 */

function toAudio(buffer, ext) {
  return ffmpeg(buffer, [
    '-vn',
    '-c:a', 'aac',
    '-b:a', '128k'
  ], ext, 'm4a')
}

/**
 * Convert Audio to Playable WhatsApp Video
 * @param {Buffer} buffer Video Buffer
 * @param {String} ext File Extension 
 */
function toVideo(buffer, ext) {
  return ffmpeg(buffer, [
    '-c:v', 'libx264',
    '-c:a', 'aac',
    '-ab', '128k',
    '-ar', '44100',
    '-crf', '32',
    '-preset', 'slow'
  ], ext, 'mp4')
}

export {
  toAudio,
  toPTT,
  toVideo,
  ffmpeg,
}

