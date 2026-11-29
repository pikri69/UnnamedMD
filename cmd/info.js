import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

import path from 'path';

function formatUptime(seconds) {
    seconds = Number(seconds);
    const d = Math.floor(seconds / (3600 * 24));
    const h = Math.floor((seconds % (3600 * 24)) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts = [];
    if (d > 0) parts.push(`${d} Hari`);
    if (h > 0) parts.push(`${h} Jam`);
    if (m > 0) parts.push(`${m} Menit`);
    if (s > 0 || parts.length === 0) parts.push(`${s} Detik`);
    return parts.join(' ');
}
export default {
    name: 'info',
    aliases: [],
    async execute(ctx) {
        const {
            sock, from, m, OWNER_NAME, totalHits, commandHits,
            BROWSER_TYPE, baileysPkg, READ_MORE, formatMb, os, settings
        } = ctx;

        const memUsage = process.memoryUsage();
        const termuxVer = process.env.TERMUX_VERSION || 'N/A';
        const androidVer = process.env.ANDROID_DATA ? 'Android (Termux)' : os.type();

        const now = new Date();
        const dateStr = now.toLocaleDateString('id-ID', {
            timeZone: 'Asia/Makassar',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        const timeStr = now.toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Makassar',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        }).replace(/:/g, '.') + ' WITA';

        const totalRamMB = os.totalmem();
        const freeRamMB = os.freemem();
        const usedRamMB = totalRamMB - freeRamMB;

        const loadAvg = os.loadavg()[0] || 0;
        const cpuCount = os.cpus().length || 1;
        const cpuLoadPercent = Math.min(100, Math.round((loadAvg / cpuCount) * 100));

        let topFeatureText = 'Belum ada';
        const sortedCommands = Object.entries(commandHits).sort((a, b) => b[1] - a[1]);
        if (sortedCommands.length > 0) {
            const [topCmd, count] = sortedCommands[0];
            topFeatureText = `${topCmd} (${count.toLocaleString('id-ID')}x)`;
        }

        const activePrefixes = (settings?.prefixes || ['.', '!', '/', '#']).map(p => `[${p}]`).join(', ');
        const noPrefixStatus = settings?.noPrefix ? ', [NO-PREFIX]' : '';
        const prefixDisplay = `${activePrefixes}${noPrefixStatus}`;

        let dependenciesList = 'N/A';
        try {
            const pkgPath = path.join(process.cwd(), 'package.json');
            delete require.cache[require.resolve(pkgPath)];
            const pkg = require(pkgPath);
            dependenciesList = Object.keys(pkg.dependencies || {}).join(', ');
        } catch (e) {
            dependenciesList = 'Gagal membaca package.json';
        }

        const serverRuntime = formatUptime(os.uptime());
        const botRuntime = formatUptime(process.uptime());

        const msgSource = m?.key?.fromMe ? 'Bot (Self)' : (m?.key?.remoteJid ? 'Remote User' : 'N/A');
        const msgChat = m?.key?.remoteJid || from || 'N/A';
        const msgId = m?.key?.id || 'N/A';
        const msgSender = m?.key?.participant || m?.participant || m?.key?.remoteJid || 'N/A';
        const cleanSender = msgSender.replace(/@s\.whatsapp\.net|@g\.us/g, '');
        const senderName = m?.pushName || 'N/A';
        const isGroup = msgChat.endsWith('@g.us');
        const groupId = isGroup ? msgChat : 'Bukan Grup';
        const isQuoted = Boolean(m?.quoted || m?.message?.extendedTextMessage?.contextInfo?.quotedMessage);

        const ownerInfo = `👤 *INFORMASI OWNER & SISTEM*

🤖 *Bot Name:* UnnamedMD
👑 *Owner:* ${OWNER_NAME}
📱 *Nomor Owner:* +62 858-2248-4910

📅 *Tanggal:* ${dateStr}
⏰ *Waktu:* ${timeStr}
⚙️ *Prefiks:* ${prefixDisplay}
${READ_MORE}
📊 *Statistik Performa & Server*
• RAM System: ${formatMb(usedRamMB)} / ${formatMb(totalRamMB)}
• Total Hit: ${totalHits.toLocaleString('id-ID')}
• Top Feature: ${topFeatureText}
• CPU Core: ${cpuCount} Core (${cpuLoadPercent}% Load)

📦 *Dependencies & Engine*
• Browser Client: ${BROWSER_TYPE}
• Baileys: v${baileysPkg.version}
• Node.js: ${process.version}
• Packages: ${dependenciesList}

💻 *Platform Info*
• OS / Platform: ${process.platform} (${androidVer})
• CPU Model: ${os.cpus()[0]?.model || 'Generic CPU'}
• Arsitektur: ${process.arch}
• Kernel Release: ${os.release()}
• Termux Version: ${termuxVer}

📊 *Statistik RAM Node.js (Process)*
• RSS: ${formatMb(memUsage.rss)}
• Heap Used: ${formatMb(memUsage.heapUsed)}
• Heap Total: ${formatMb(memUsage.heapTotal)}
• External: ${formatMb(memUsage.external)}

⏳ *Runtime Info*
• Runtime Server: ${serverRuntime}
• Runtime Bot: ${botRuntime}
`;

        await sock.sendMessage(from, { text: ownerInfo }, { quoted: m });
    }
};

