import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function toArgs(url, flags = {}) {
  const args = [url];
  for (const [key, val] of Object.entries(flags)) {
    if (val === false || val == null) continue;
    const flag = key.length === 1
      ? `-${key}`
      : `--${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
    const items = Array.isArray(val) ? val : [val];
    for (const item of items) {
      if (item === true) args.push(flag);
      else if (item !== false && item != null) args.push(flag, String(item));
    }
  }
  return args;
}

export function create(bin = 'yt-dlp') {
  const run = async (url, flags = {}, opts = {}) => {
    const { stdout } = await execFileAsync(bin, toArgs(url, flags), {
      maxBuffer: 50 * 1024 * 1024,
      ...opts,
    });
    if (!(flags.dumpSingleJson || flags.dumpJson)) return stdout;
    try {
      return JSON.parse(stdout);
    } catch (err) {
      throw new Error(`yt-dlp returned invalid JSON: ${err.message}`);
    }
  };
  run.exec = (url, flags = {}, opts = {}) => spawn(bin, toArgs(url, flags), opts);
  return run;
}

export default Object.assign(create('yt-dlp'), { create });
