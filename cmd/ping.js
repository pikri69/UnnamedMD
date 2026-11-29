export default {
    name: 'ping',
    aliases: [],
    async execute(ctx) {
        const { sock, from, m, botStartTime, mode, runtime } = ctx;

        const rawTime = m?.messageTimestamp;
        const msgTime = rawTime 
            ? (typeof rawTime === 'number' ? rawTime : rawTime?.low || Math.floor(Date.now() / 1000)) * 1000 
            : Date.now();

        const latency = Math.max(0, Date.now() - msgTime);
        const uptime = runtime ? runtime((Date.now() - botStartTime) / 1000) : '0s';

        await sock.sendMessage(
            from,
            { text: `🏓 *Ping!*\n\n⚡ *Latensi:* ${latency} ms\n⏱️ *Uptime:* ${uptime}\n⚙️ *Mode:* ${(mode || 'PUBLIC').toUpperCase()}` },
            { quoted: m }
        );
    }
};
