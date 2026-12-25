import fs from 'node:fs';
import fsP from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fileRegistry = new Map(); // file -> { mtimeMs, keys: string[], cmd }
let activeWatcher = null;

const cleanName = (str) => str.toLowerCase().replace(/^[.!]/, '');

function unregisterFile(commands, file) {
    const entry = fileRegistry.get(file);
    if (!entry) return;

    try {
        if (typeof entry.cmd?.onUnload === 'function') entry.cmd.onUnload();
        else if (typeof entry.cmd?.cleanup === 'function') entry.cmd.cleanup();
    } catch (e) {
        console.error(`[UNLOAD CMD ERROR] ${file}:`, e.message);
    }

    for (const key of entry.keys) {
        if (commands.get(key) === entry.cmd) {
            commands.delete(key);
        }
    }
    fileRegistry.delete(file);
}

async function loadSingleCommand(commands, cmdDir, file, disabledCmds = []) {
    if (!file.endsWith('.js') || file.endsWith('.bak') || disabledCmds.includes(file)) {
        unregisterFile(commands, file);
        return;
    }

    const fp = path.join(cmdDir, file);
    let stat;
    try {
        stat = await fsP.stat(fp);
        if (!stat.isFile()) return;
    } catch {
        unregisterFile(commands, file);
        return;
    }

    const prev = fileRegistry.get(file);
    if (prev && prev.mtimeMs === stat.mtimeMs) return;

    unregisterFile(commands, file);

    try {
        const url = `${pathToFileURL(fp).href}?v=${stat.mtimeMs}`;
        const mod = await import(url);
        const cmd = mod.default ?? mod;

        if (cmd?.name && typeof cmd.execute === 'function') {
            const keys = [cleanName(cmd.name)];
            if (Array.isArray(cmd.aliases)) {
                for (const a of cmd.aliases) keys.push(cleanName(a));
            }

            for (const k of keys) commands.set(k, cmd);
            fileRegistry.set(file, { mtimeMs: stat.mtimeMs, keys, cmd });
        }
    } catch (e) {
        console.error(`[LOAD CMD ERROR] ${file}:`, e.message);
    }
}

async function loadCommands(commands, getConfig, targetFile = null) {
    const cmdDir = path.resolve(__dirname, '..', 'cmd');
    try {
        await fsP.mkdir(cmdDir, { recursive: true });
        const config = await getConfig();
        const disabledCmds = config.disabledCmds || [];

        if (targetFile) {
            await loadSingleCommand(commands, cmdDir, targetFile, disabledCmds);
            return;
        }

        const files = await fsP.readdir(cmdDir);
        const validSet = new Set(files.filter(f => f.endsWith('.js') && !f.endsWith('.bak')));

        for (const trackedFile of fileRegistry.keys()) {
            if (!validSet.has(trackedFile)) {
                unregisterFile(commands, trackedFile);
            }
        }

        await Promise.all(
            Array.from(validSet).map(file => loadSingleCommand(commands, cmdDir, file, disabledCmds))
        );
    } catch (e) {
        console.error('[READ DIR ERROR]', e.message);
    }
}

function watchCommands(commands, getConfig) {
    if (activeWatcher) return activeWatcher;

    const cmdDir = path.resolve(__dirname, '..', 'cmd');
    const pendingFiles = new Set();
    let cmdReloadTimer = null;

    if (fs.existsSync(cmdDir)) {
        activeWatcher = fs.watch(cmdDir, (_event, filename) => {
            if (!filename || !filename.endsWith('.js') || filename.endsWith('.bak')) return;
            pendingFiles.add(filename);

            clearTimeout(cmdReloadTimer);
            cmdReloadTimer = setTimeout(async () => {
                const batch = Array.from(pendingFiles);
                pendingFiles.clear();

                for (const file of batch) {
                    await loadCommands(commands, getConfig, file);
                    console.log(`[AUTO RELOAD] Perubahan terdeteksi di cmd/${file}, plugin dimuat ulang.`);
                }
            }, 300);
        });
    }

    return activeWatcher;
}

export { loadCommands, watchCommands };
export default { loadCommands, watchCommands };
