import fs from 'node:fs';
import fsP from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadCommands(commands, getConfig) {
    commands.clear();
    const cmdDir = path.join(process.cwd(), 'cmd');
    try {
        await fsP.mkdir(cmdDir, { recursive: true });
        const config = await getConfig();
        const disabledCmds = config.disabledCmds || [];

        const files = await fsP.readdir(cmdDir);
        const cmdFiles = files.filter(f => f.endsWith('.js') && !f.endsWith('.bak'));

        for (const file of cmdFiles) {
            if (disabledCmds.includes(file)) continue;
            try {
                const fp = path.join(cmdDir, file);
                const url = `${pathToFileURL(fp).href}?t=${Date.now()}`;
                const mod = await import(url);
                const cmd = mod.default ?? mod;

                if (cmd.name && typeof cmd.execute === 'function') {
                    const cleanName = (str) => str.toLowerCase().replace(/^[.!]/, '');
                    commands.set(cleanName(cmd.name), cmd);
                    if (Array.isArray(cmd.aliases)) {
                        cmd.aliases.forEach(a => commands.set(cleanName(a), cmd));
                    }
                }
            } catch (e) {
                console.error(`[LOAD CMD ERROR] ${file}:`, e.message);
            }
        }
    } catch (e) {
        console.error('[READ DIR ERROR]', e.message);
    }
}

function watchCommands(commands, getConfig) {
    const cmdDir = path.join(process.cwd(), 'cmd');
    let cmdReloadTimer;
    if (fs.existsSync(cmdDir)) {
        fs.watch(cmdDir, (event, filename) => {
            if (!filename || !filename.endsWith('.js')) return;
            clearTimeout(cmdReloadTimer);
            cmdReloadTimer = setTimeout(async () => {
                await loadCommands(commands, getConfig);
                console.log(`[AUTO RELOAD] Perubahan terdeteksi di cmd/${filename}, plugin dimuat ulang.`);
            }, 300);
        });
    }
}

export { loadCommands, watchCommands };
export default { loadCommands, watchCommands };
