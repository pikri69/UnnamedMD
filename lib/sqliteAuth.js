import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initAuthCreds, BufferJSON, proto } from '@whiskeysockets/baileys';

const MAX_CACHE_SIZE = 2000;

export async function useSqliteAuthState(dbPath = 'auth/auth.db') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -8000;
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS auth (
            id TEXT PRIMARY KEY,
            data TEXT NOT NULL
        ) WITHOUT ROWID;
    `);

    const stmtWrite = db.prepare(
        'INSERT INTO auth (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
    );
    const stmtDelete = db.prepare('DELETE FROM auth WHERE id = ?');
    const stmtRead = db.prepare('SELECT data FROM auth WHERE id = ?');

    const cache = new Map();

    const cacheSet = (key, val) => {
        if (cache.has(key)) cache.delete(key);
        else if (cache.size >= MAX_CACHE_SIZE) {
            cache.delete(cache.keys().next().value);
        }
        cache.set(key, val);
    };

    const writeData = (id, data) => {
        stmtWrite.run(id, JSON.stringify(data, BufferJSON.replacer));
        cacheSet(id, data);
    };

    const removeData = (id) => {
        stmtDelete.run(id);
        cache.delete(id);
    };

    const readOne = (id) => {
        if (cache.has(id)) return cache.get(id);
        const row = stmtRead.get(id);
        const val = row ? JSON.parse(row.data, BufferJSON.reviver) : null;
        if (val !== null) cacheSet(id, val);
        return val;
    };

    const creds = readOne('creds') || initAuthCreds();

    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    const missing = [];

                    for (const id of ids) {
                        const key = `${type}-${id}`;
                        if (cache.has(key)) {
                            let val = cache.get(key);
                            if (type === 'app-state-sync-key' && val) {
                                val = proto.Message.AppStateSyncKeyData.fromObject(val);
                            }
                            data[id] = val;
                        } else {
                            data[id] = null;
                            missing.push(id);
                        }
                    }

                    if (missing.length > 0) {
                        const keys = missing.map(id => `${type}-${id}`);
                        const placeholders = keys.map(() => '?').join(',');
                        const rows = db.prepare(`SELECT id, data FROM auth WHERE id IN (${placeholders})`).all(...keys);
                        const prefixLen = type.length + 1;

                        for (const row of rows) {
                            const id = row.id.slice(prefixLen);
                            let val = JSON.parse(row.data, BufferJSON.reviver);
                            cacheSet(row.id, val);
                            if (type === 'app-state-sync-key' && val) {
                                val = proto.Message.AppStateSyncKeyData.fromObject(val);
                            }
                            data[id] = val;
                        }
                    }

                    return data;
                },
                set: async (data) => {
                    db.exec('BEGIN');
                    try {
                        for (const category in data) {
                            for (const id in data[category]) {
                                const value = data[category][id];
                                const key = `${category}-${id}`;
                                if (value) writeData(key, value);
                                else removeData(key);
                            }
                        }
                        db.exec('COMMIT');
                    } catch (err) {
                        db.exec('ROLLBACK');
                        throw err;
                    }
                }
            }
        },
        saveCreds: () => writeData('creds', creds)
    };
}
