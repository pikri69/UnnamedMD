import axios from 'axios';
export default {
    name: 'spotify',
    aliases: [],

    async execute(ctx) {
        const { sock, m, from, args, prefix } = ctx;
        const http = ctx.axios || axios;

        const baseUrl = 'https://spotmp3.net';

        const headers = {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
            Accept: 'application/json, text/plain, */*',
            Origin: 'https://spotsaver.net',
            Referer: 'https://spotsaver.net/'
        };

        function normalize(text = '') {
            return String(text)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9\s]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        }

        function fmtDuration(ms) {
            if (ms == null || isNaN(ms)) return null;

            const seconds = Math.round(Number(ms) / 1000);

            return `${Math.floor(seconds / 60)}:${String(
                seconds % 60
            ).padStart(2, '0')}`;
        }

        await sock.sendMessage(from, {
            react: { text: '⏳', key: m.key }
        });

        async function searchSpotify(query) {
            const { data } = await http.get(
                `${baseUrl}/api/v1/search`,
                {
                    params: { q: query },
                    headers,
                    timeout: 30000
                }
            );

            const tracks =
                data?.sections?.find(
                    section => section.type === 'track'
                )?.items || [];

            return tracks.map(item => {
                const tid =
                    item.id ||
                    item.url?.match(/track\/([A-Za-z0-9]+)/)?.[1] ||
                    null;

                return {
                    title: item.title || null,
                    artist: item.subtitle || null,
                    album: item.album || null,
                    duration: fmtDuration(item.duration_ms),
                    cover:
                        item.cover ||
                        item.image ||
                        item.thumbnail ||
                        null,
                    date: item.date || item.release_date || null,
                    tid,
                    spotifyUrl:
                        item.url ||
                        (tid
                            ? `https://open.spotify.com/track/${tid}`
                            : null)
                };
            });
        }

        function findBestTrack(tracks, query) {
            if (!tracks.length) return null;

            const parts = query.split(/\s+-\s+/);
            const hasArtist = parts.length >= 2;

            const wantedTitle = normalize(
                hasArtist ? parts.slice(0, -1).join(' ') : query
            );

            const wantedArtist = normalize(
                hasArtist ? parts.slice(-1).join(' ') : ''
            );

            const tokens = text =>
                normalize(text).split(' ').filter(Boolean);

            const similarity = (wanted, actual) => {
                if (!wanted || !actual) return 0;
                if (wanted === actual) return 100;
                if (actual.includes(wanted)) return 85;
                if (wanted.includes(actual)) return 70;

                const wantedTokens = tokens(wanted);
                const actualTokens = new Set(tokens(actual));

                if (!wantedTokens.length) return 0;

                const matched = wantedTokens.filter(
                    token => actualTokens.has(token)
                ).length;

                return (matched / wantedTokens.length) * 60;
            };

            return tracks
                .map(track => {
                    const title = normalize(track.title);
                    const artist = normalize(track.artist);

                    let score;

                    if (hasArtist) {
                        score =
                            similarity(wantedTitle, title) * 0.7 +
                            similarity(wantedArtist, artist) * 0.3;
                    } else {
                        score = similarity(wantedTitle, title);

                        if (artist === wantedTitle) score += 10;
                    }

                    return { track, score };
                })
                .sort((a, b) => b.score - a.score)[0]?.track || null;
        }

        async function downloadSpotify(url) {
            const spotify = await http.get(
                'https://spotsaver.net/api/spotify/',
                {
                    params: { url },
                    headers,
                    timeout: 30000
                }
            );

            const item = spotify.data?.items?.[0];

            if (!item) {
                return {
                    error: 'Track Spotify tidak ditemukan.'
                };
            }

            const getId = await http.post(
                'https://spotsaver.net/api/get-id/',
                {
                    title: item.title,
                    artist: item.artist
                },
                {
                    headers: {
                        ...headers,
                        'Content-Type': 'application/json'
                    },
                    timeout: 30000
                }
            );

            const videoId = getId.data?.videoId;

            if (!videoId) {
                return {
                    error: 'Video ID tidak ditemukan.'
                };
            }

            const download = await http.post(
                'https://spotsaver.net/api/download/',
                {
                    videoId,
                    candidateIds: [],
                    format: 'mp3',
                    title: `${item.title} - ${item.artist}`,
                    licenseKey: null
                },
                {
                    headers: {
                        ...headers,
                        'Content-Type': 'application/json'
                    },
                    timeout: 60000
                }
            );

            const downloadUrl =
                download.data?.url ||
                download.data?.download ||
                download.data?.downloadUrl ||
                download.data?.audio ||
                download.data?.result?.url ||
                download.data?.result?.download ||
                null;

            if (!downloadUrl) {
                return {
                    error: 'URL audio tidak ditemukan.'
                };
            }

            return {
                title: item.title || 'Unknown Title',
                artist: item.artist || 'Unknown Artist',
                album: item.album || '-',
                duration: item.duration || '-',
                cover:
                    item.cover ||
                    item.image ||
                    item.thumbnail ||
                    item.album?.cover ||
                    item.album?.image ||
                    null,
                date: item.release_date || item.date || '-',
                spotify: url,
                download: downloadUrl
            };
        }

        try {
            const query = args.join(' ').trim();

            if (!query) {
                return m.reply(
                    `Masukkan judul lagu!\n\n` +
                    `Contoh: ${prefix}play Hampa - Ari Lasso`
                );
            }

            const tracks = await searchSpotify(query);

            if (!tracks.length) {
                return m.reply('❌ Lagu tidak ditemukan.');
            }

            const selected = findBestTrack(tracks, query);

            if (!selected?.spotifyUrl) {
                return m.reply(
                    '❌ URL Spotify untuk lagu yang cocok tidak ditemukan.'
                );
            }

            const result = await downloadSpotify(
                selected.spotifyUrl
            );

            if (result.error || !result.download) {
                return m.reply(
                    `❌ ${result.error || 'URL audio tidak tersedia.'}`
                );
            }

            await sock.sendMessage(
                from,
                {
                    audio: {
                        url: result.download
                    },
                    mimetype: 'audio/mpeg',
                    fileName: `${result.title} - ${result.artist}.mp3`,
                    ptt: false
                },
                { quoted: m }
            );

            await sock.sendMessage(
                from,
                {
                    text:
                        `🎵 *${result.title}*\n` +
                        `👤 Artis: ${result.artist}\n` +
                        `💿 Album: ${result.album || '-'}\n` +
                        `⏱️ Durasi: ${result.duration || '-'}\n` +
                        `📅 Rilis: ${result.date || '-'}\n` +
                        `🔗 Spotify: ${result.spotify}`
                },
                { quoted: m }
            );

        } catch (err) {
            console.error(
                '[PLAY ERROR]',
                err.response?.data || err
            );

            const message =
                err.response?.data?.message ||
                err.response?.data?.error ||
                err.message ||
                'Terjadi kesalahan.';

            await m.reply(
                `❌ Gagal memproses lagu.\n${message}`
            );
        }
    }
};
