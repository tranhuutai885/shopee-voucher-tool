const API_URL = 'https://open-api.affiliate.shopee.vn/graphql';
const { waitUntil } = require('@vercel/functions');
const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const SHOPEE_HOST = (host) => host === 'shopee.vn' || host.endsWith('.shopee.vn') || host === 'shope.ee';
const isExternalUrl = (value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !SHOPEE_HOST(url.hostname.toLowerCase());
  }
  catch { return false; }
};

function signature(appId, timestamp, payload, secret) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(`${appId}${timestamp}${payload}${secret}`).digest('hex');
}

function elapsedMs(startedAt) {
  return Math.max(0, Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6));
}

function unwrapShopeeDestination(url) {
  let current = url;
  for (let hop = 0; hop < 3; hop += 1) {
    const destination = ['origin_link', 'next', 'url', 'redirect', 'redirect_url']
      .map((key) => current.searchParams.get(key))
      .find((value) => value && /^https:\/\//i.test(value));
    if (!destination) break;
    let parsed;
    try { parsed = new URL(destination); } catch { break; }
    if (parsed.protocol !== 'https:' || !SHOPEE_HOST(parsed.hostname.toLowerCase())) break;
    current = parsed;
  }
  return current;
}

function isPublicIPv4(address) {
  const values = address.split('.').map(Number);
  if (values.length !== 4 || values.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b, c] = values;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

function isPublicIPv6(address) {
  let value = address.toLowerCase().split('%')[0];
  if (value.startsWith('0:0:0:0:0:ffff:')) value = value.replace(/^0:0:0:0:0:ffff:/, '::ffff:');
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice(7);
    if (mapped.includes('.')) return isPublicIPv4(mapped);
    const parts = mapped.split(':');
    if (parts.length === 2) {
      const high = Number.parseInt(parts[0], 16);
      const low = Number.parseInt(parts[1], 16);
      if (Number.isFinite(high) && Number.isFinite(low)) {
        return isPublicIPv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
      }
    }
    return false;
  }
  // Only permit globally routed unicast (2000::/3); block documentation,
  // benchmarking, ORCHID, and 6to4 ranges within that allocation.
  const firstHextet = Number.parseInt(value.split(':')[0] || '0', 16);
  if (!Number.isFinite(firstHextet) || firstHextet < 0x2000 || firstHextet > 0x3fff) return false;
  return !/^2001:(db8|0*10|2|20):/.test(value) && !/^2002:/.test(value);
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return isPublicIPv4(address);
  if (family === 6) return isPublicIPv6(address);
  return false;
}

async function resolvePublicAddresses(url, deadline) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new Error('Link phải trỏ tới domain public.');
  }
  if (url.username || url.password || (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80'))) {
    throw new Error('Link chứa thông tin đăng nhập hoặc cổng không được hỗ trợ.');
  }

  const family = net.isIP(hostname);
  let addresses;
  if (family) {
    addresses = [{ address: hostname, family }];
  } else {
    let timer;
    try {
      addresses = await Promise.race([
        dns.lookup(hostname, { all: true, verbatim: true }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('dns timeout')), Math.max(1, deadline - Date.now())); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error('Domain không trỏ tới địa chỉ public an toàn.');
  }
  return addresses;
}

function requestRedirect(url, addresses, timeoutMs) {
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      callback(value);
    };
    const pinnedLookup = (_hostname, options, callback) => {
      if (options?.all) return callback(null, addresses);
      const address = addresses[0];
      callback(null, address.address, address.family);
    };
    const request = client.request(url, {
      method: 'GET',
      lookup: pinnedLookup,
      servername: net.isIP(url.hostname.replace(/^\[|\]$/g, '')) ? undefined : url.hostname,
      headers: { 'User-Agent': 'TOSCHAFF-Link-Resolver/1.0', Accept: '*/*' },
    }, (response) => {
      const result = { status: response.statusCode || 0, location: response.headers.location || '' };
      response.destroy();
      finish(resolve, result);
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error('timeout')));
    request.once('error', (error) => finish(reject, error));
    request.end();
  });
}

async function resolveOriginUrl(inputUrl) {
  const startedAt = process.hrtime.bigint();
  let current;
  try {
    current = new URL(inputUrl);
  } catch {
    throw new Error('Link không hợp lệ.');
  }

  if (!['http:', 'https:'].includes(current.protocol)) throw new Error('Chỉ nhận link HTTP hoặc HTTPS.');
  if (SHOPEE_HOST(current.hostname.toLowerCase())) {
    current.protocol = 'https:';
    return { url: unwrapShopeeDestination(current).toString(), durationMs: 0 };
  }

  // Resolve any public URL, pin DNS results, then accept only a Shopee destination.
  const deadline = Date.now() + 5000;
  for (let hop = 0; hop < 5; hop += 1) {
    if (Date.now() >= deadline) throw new Error('Mở link bọc quá thời gian chờ.');
    const addresses = await resolvePublicAddresses(current, deadline);
    try {
      const response = await requestRedirect(current, addresses, Math.max(1, deadline - Date.now()));
      if (![301, 302, 303, 307, 308].includes(response.status) || !response.location) {
        throw new Error('Link không chuyển hướng tới trang Shopee.');
      }
      let next;
      try { next = new URL(response.location, current); }
      catch { throw new Error('Link bọc trả về địa chỉ đích không hợp lệ.'); }
      if (!['http:', 'https:'].includes(next.protocol)) throw new Error('Link chuyển hướng tới giao thức không được hỗ trợ.');
      if (SHOPEE_HOST(next.hostname.toLowerCase())) {
        next.protocol = 'https:';
        return { url: unwrapShopeeDestination(next).toString(), durationMs: elapsedMs(startedAt) };
      }
      current = next;
    } catch (error) {
      if (error.message === 'timeout') throw new Error('Mở link bọc quá thời gian chờ.');
      if (error.message.startsWith('Link ')) throw error;
      throw new Error('Không mở được link bọc để kiểm tra đích Shopee.');
    }
  }

  throw new Error('Link bọc chuyển hướng quá nhiều lần.');
}

async function createShortLink(originUrl, subIds, env) {
  const ids = subIds.map((id) => String(id || '').trim()).filter(Boolean);
  const subPart = ids.length ? `, subIds:[${ids.map((id) => JSON.stringify(id)).join(',')}]` : '';
  const query = `mutation { generateShortLink(input:{originUrl:${JSON.stringify(originUrl)}${subPart}}){ shortLink } }`;
  const payload = JSON.stringify({ query });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const sig = signature(env.APP_ID, timestamp, payload, env.SECRET_KEY);
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${env.APP_ID}, Timestamp=${timestamp}, Signature=${sig}`,
    },
    body: payload,
  });
  const data = await response.json();
  if (!response.ok || data.errors?.length) throw new Error(data.errors?.[0]?.message || `Shopee API trả lỗi ${response.status}`);
  const shortLink = data.data?.generateShortLink?.shortLink;
  if (!shortLink) throw new Error('Shopee API không trả shortlink.');
  return shortLink;
}

export default async function handler(req, res) {
  const env = process.env;
  if (req.method === 'GET') {
    if (!env.SUB_ID1) return res.status(503).json({ error: 'Chưa cấu hình SUB_ID1.' });
    return res.status(200).json({ subId1: env.SUB_ID1 });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Chỉ hỗ trợ GET và POST.' });
  if (!env.APP_ID || !env.SECRET_KEY || !env.SUB_ID1) {
    return res.status(503).json({ error: 'Admin cần cấu hình APP_ID, SECRET_KEY và SUB_ID1 trong Vercel Environment Variables.' });
  }

  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length || items.length > 50) return res.status(400).json({ error: 'Gửi từ 1 đến 50 link mỗi lần.' });

  const crypto = require('crypto');
  const requestId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  let firstShopeeApiAt = null;
  let lastShopeeApiAt = null;
  let firstWrapperStartAt = null;
  let lastWrapperEndAt = null;
  let wrappedInputCount = 0;

  const results = await Promise.all(items.map(async (item) => {
    const url = String(item?.url || '').trim();
    const subIds = Array.isArray(item?.subIds) ? item.subIds.map((id) => String(id || '').trim()) : [];
    let resolvedUrl = '';
    let wrapperResolveMs = 0;
    const hasExternalInput = isExternalUrl(url);
    const wrapperStartedAt = process.hrtime.bigint();
    if (hasExternalInput) {
      wrappedInputCount += 1;
      if (firstWrapperStartAt === null || wrapperStartedAt < firstWrapperStartAt) firstWrapperStartAt = wrapperStartedAt;
    }

    let resolved;
    try {
      resolved = await resolveOriginUrl(url);
    } catch (error) {
      wrapperResolveMs = hasExternalInput ? elapsedMs(wrapperStartedAt) : 0;
      return { url, resolvedUrl, subIds, error: error.message, wrapperResolveMs, shopeeApiMs: 0 };
    } finally {
      if (hasExternalInput) {
        const wrapperEndedAt = process.hrtime.bigint();
        if (lastWrapperEndAt === null || wrapperEndedAt > lastWrapperEndAt) lastWrapperEndAt = wrapperEndedAt;
      }
    }

    resolvedUrl = resolved.url;
    wrapperResolveMs = resolved.durationMs;
    const apiStartedAt = process.hrtime.bigint();
    if (firstShopeeApiAt === null || apiStartedAt < firstShopeeApiAt) firstShopeeApiAt = apiStartedAt;
    try {
      const shortLink = await createShortLink(resolved.url, [env.SUB_ID1, ...subIds], env);
      return { url, resolvedUrl, subIds, shortLink, wrapperResolveMs, shopeeApiMs: elapsedMs(apiStartedAt) };
    } catch (error) {
      return { url, resolvedUrl, subIds, error: error.message, wrapperResolveMs, shopeeApiMs: elapsedMs(apiStartedAt) };
    } finally {
      const apiEndedAt = process.hrtime.bigint();
      if (lastShopeeApiAt === null || apiEndedAt > lastShopeeApiAt) lastShopeeApiAt = apiEndedAt;
    }
  }));

  const wrapperResolveWallMs = firstWrapperStartAt === null || lastWrapperEndAt === null
    ? null
    : Math.max(0, Math.round(Number(lastWrapperEndAt - firstWrapperStartAt) / 1e6));
  const shopeeApiWallMs = firstShopeeApiAt === null || lastShopeeApiAt === null
    ? 0
    : Math.max(0, Math.round(Number(lastShopeeApiAt - firstShopeeApiAt) / 1e6));
  const gatewayUrl = env.DASHBOARD_GATEWAY_URL;
  const gatewayToken = env.DASHBOARD_GATEWAY_TOKEN;
  const auditQueued = Boolean(gatewayUrl && gatewayToken);

  if (auditQueued) {
    const logPromise = (async () => {
      try {
        const logUrl = new URL(gatewayUrl);
        logUrl.searchParams.set('token', gatewayToken);
        const logResponse = await fetch(logUrl.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'log_shortlink_request',
            request: {
              requestId,
              createdAt,
              kocSubId1: env.SUB_ID1,
              mode: req.body?.mode === 'text' ? 'text' : 'bulk',
              originalText: req.body?.mode === 'text' ? String(req.body?.originalText || '') : '',
              inputCount: results.length,
              resultSummary: `${results.filter((item) => item.shortLink).length} success, ${results.filter((item) => item.error).length} failed`,
              wrapperResolveWallMs,
              shopeeApiWallMs,
            },
            links: results.map((item, index) => ({
              requestId,
              createdAt,
              kocSubId1: env.SUB_ID1,
              mode: req.body?.mode === 'text' ? 'text' : 'bulk',
              itemIndex: index + 1,
              originalUrl: item.url,
              subIds: item.subIds,
              shortLink: item.shortLink || '',
              status: item.shortLink ? 'success' : 'failed',
              errorMessage: item.error || '',
            })),
          }),
        });
        const logResult = await logResponse.json();
        if (!logResponse.ok || logResult?.ok !== true) {
          console.error('Central KOC activity log rejected request', logResponse.status, requestId);
          return;
        }
      } catch (error) {
        console.error('Central KOC activity log failed', requestId, error);
      }
    })();
    waitUntil(logPromise);
  } else {
    console.error('Central KOC activity log is not configured');
  }

  console.info('shortlink_timing', JSON.stringify({
    requestId,
    count: results.length,
    wrapperInputCount: wrappedInputCount,
    wrapperResolveWallMs,
    shopeeApiWallMs,
    auditQueued,
    successCount: results.filter((item) => item.shortLink).length,
  }));

  return res.status(200).json({
    requestId,
    results,
    auditQueued,
    auditLogged: auditQueued ? null : false,
    timings: { wrapperResolveWallMs, shopeeApiWallMs },
  });
}
