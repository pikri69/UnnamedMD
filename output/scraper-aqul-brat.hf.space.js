import axios from 'axios';

const DEFAULT_ENDPOINT = 'https://aqul-brat.hf.space/api/brat';

function normalizeTarget(inputUrl, textOverride) {
  let parsed;
  try {
    parsed = new URL(inputUrl || `${DEFAULT_ENDPOINT}?text=halo`);
  } catch {
    parsed = new URL(`${DEFAULT_ENDPOINT}?text=halo`);
  }

  const isApiEndpoint = parsed.pathname.includes('/api/brat');
  const endpointUrl = isApiEndpoint
    ? `${parsed.origin}${parsed.pathname}`
    : DEFAULT_ENDPOINT;

  const textParam =
    typeof textOverride === 'string' && textOverride.trim().length > 0
      ? textOverride.trim()
      : (parsed.searchParams.get('text') || 'halo').trim();

  const requestUrl = new URL(endpointUrl);
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key !== 'text') {
      requestUrl.searchParams.set(key, value);
    }
  }
  requestUrl.searchParams.set('text', textParam);

  return {
    endpointUrl,
    requestUrl: requestUrl.toString(),
    text: textParam
  };
}

export async function scrape(url, options = {}) {
  const source = 'aqul-brat-hf';
  const { endpointUrl, requestUrl, text } = normalizeTarget(url, options?.text);

  try {
    const response = await axios.get(requestUrl, {
      responseType: 'arraybuffer',
      timeout: options?.timeout ?? 20000,
      validateStatus: () => true,
      headers: {
        Accept: 'image/png,image/*,*/*;q=0.8',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: `${new URL(requestUrl).origin}/`
      }
    });

    const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
    const buffer = Buffer.isBuffer(response.data)
      ? response.data
      : Buffer.from(response.data || []);

    if (response.status < 200 || response.status >= 300) {
      return {
        ok: false,
        error: `HTTP ${response.status} saat mengakses endpoint Brat generator`,
        status: response.status,
        responseData: {
          contentType,
          byteLength: buffer.length,
          preview: buffer.toString('utf8', 0, 500)
        }
      };
    }

    const isPng =
      contentType.includes('image/png') ||
      (buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47);

    const mimeType = isPng ? 'image/png' : contentType || 'application/octet-stream';
    const base64Image = buffer.toString('base64');
    const dataUri = `data:${mimeType};base64,${base64Image}`;

    const mediaItem = {
      type: 'image',
      mimeType,
      url: requestUrl,
      bytes: buffer.length,
      base64: base64Image,
      dataUri
    };

    return {
      ok: true,
      source,
      targetUrl: requestUrl,
      status: response.status,
      media: [mediaItem],
      data: {
        generatorEndpoint: endpointUrl,
        text,
        contentType: mimeType,
        byteLength: buffer.length,
        isPng,
        image: mediaItem
      }
    };
  } catch (err) {
    const status = err?.response?.status ?? null;
    const rawData = err?.response?.data;
    let responseData = null;

    if (rawData) {
      const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
      responseData = {
        byteLength: buf.length,
        preview: buf.toString('utf8', 0, 500)
      };
    }

    return {
      ok: false,
      error: err?.message || 'Gagal mengambil gambar dari Brat generator',
      status,
      responseData
    };
  }
}

export default { scrape };