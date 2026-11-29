import PDFDocument from 'pdfkit';

const albumCache = new Map();
const albumTimeouts = new Map();

const ALBUM_TIMEOUT = 60_000;

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 30;

function getCacheKey(from, sender) {
    return `${from}:${sender}`;
}

function resetAlbumTimeout(cacheKey) {
    const previous = albumTimeouts.get(cacheKey);

    if (previous) {
        clearTimeout(previous);
    }

    const timeout = setTimeout(() => {
        albumCache.delete(cacheKey);
        albumTimeouts.delete(cacheKey);
    }, ALBUM_TIMEOUT);

    albumTimeouts.set(cacheKey, timeout);
}

function createPDF(images) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                margins: {
                    top: MARGIN,
                    bottom: MARGIN,
                    left: MARGIN,
                    right: MARGIN
                },
                autoFirstPage: false,
                compress: true
            });

            const chunks = [];

            doc.on('data', chunk => chunks.push(chunk));

            doc.on('end', () => {
                resolve(Buffer.concat(chunks));
            });

            doc.on('error', reject);

            for (const image of images) {
                doc.addPage({
                    size: 'A4',
                    margins: {
                        top: MARGIN,
                        bottom: MARGIN,
                        left: MARGIN,
                        right: MARGIN
                    }
                });

                doc.image(
                    image,
                    MARGIN,
                    MARGIN,
                    {
                        fit: [
                            A4_WIDTH - MARGIN * 2,
                            A4_HEIGHT - MARGIN * 2
                        ],
                        align: 'center',
                        valign: 'center'
                    }
                );
            }

            doc.end();

        } catch (error) {
            reject(error);
        }
    });
}

async function downloadImage(m) {
    if (m.isImage && typeof m.download === 'function') {
        const buffer = await m.download();

        if (Buffer.isBuffer(buffer)) {
            return buffer;
        }
    }

    if (
        m.quoted?.isImage &&
        typeof m.quoted.download === 'function'
    ) {
        const buffer = await m.quoted.download();

        if (Buffer.isBuffer(buffer)) {
            return buffer;
        }
    }

    return null;
}

export default {
    name: 'topdf',
    aliases: ['pdf'],

    async execute(ctx) {
        const {
            sock,
            m,
            from,
            sender,
            args
        } = ctx;

        const action = (args[0] || '').toLowerCase();

        const cacheKey = getCacheKey(from, sender);

        if (action === 'merge') {
            const cached = albumCache.get(cacheKey);

            if (!cached || cached.size === 0) {
                return;
            }

            try {
                const sortedImages = [...cached.entries()]
                    .sort((a, b) => a[0] - b[0])
                    .map(([page, buffer]) => buffer);

                const pdfBuffer = await createPDF(sortedImages);

                await sock.sendMessage(
                    from,
                    {
                        document: pdfBuffer,
                        mimetype: 'application/pdf',
                        fileName: 'album.pdf'
                    },
                    {
                        quoted: m
                    }
                );

                albumCache.delete(cacheKey);

                const timeout = albumTimeouts.get(cacheKey);

                if (timeout) {
                    clearTimeout(timeout);
                    albumTimeouts.delete(cacheKey);
                }

            } catch (error) {
                console.error('[TOPDF MERGE ERROR]', error);

                return m.reply(
                    '❌ Gagal membuat PDF:\n' +
                    error.message
                );
            }

            return;
        }

        const imageBuffer = await downloadImage(m);

        if (!imageBuffer) {
            return m.reply(
                '❌ Gambar tidak ditemukan.\n\n' +
                'Reply foto dengan .topdf\n' +
                'Atau gunakan caption .topdf 1, .topdf 2, dst.'
            );
        }

        if (!action) {
            try {
                const pdfBuffer = await createPDF([
                    imageBuffer
                ]);

                await sock.sendMessage(
                    from,
                    {
                        document: pdfBuffer,
                        mimetype: 'application/pdf',
                        fileName: 'image.pdf'
                    },
                    {
                        quoted: m
                    }
                );

            } catch (error) {
                console.error('[TOPDF ERROR]', error);

                return m.reply(
                    '❌ Gagal mengonversi gambar:\n' +
                    error.message
                );
            }

            return;
        }

        const pageNumber = Number(action);

        if (
            !Number.isInteger(pageNumber) ||
            pageNumber < 1
        ) {
            return m.reply(
                '❌ Nomor halaman tidak valid.\n\n' +
                'Contoh:\n' +
                '.topdf 1\n' +
                '.topdf 2\n' +
                '.topdf 3'
            );
        }

        if (!albumCache.has(cacheKey)) {
            albumCache.set(cacheKey, new Map());
        }

        const cached = albumCache.get(cacheKey);

        cached.set(pageNumber, imageBuffer);

        resetAlbumTimeout(cacheKey);

        return;
    }
};
