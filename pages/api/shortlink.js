const API_URL = 'https://open-api.affiliate.shopee.vn/graphql';
const { waitUntil } = require('@vercel/functions');
const SHOPEE_HOST = (host) => host === 'shopee.vn' || host.endsWith('.shopee.vn') || host === 'shope.ee';
const WRAPPER_HOST = (host) => host === 'daoshopee.com' || host === 'www.daoshopee.com';
const isWrapperUrl = (value) => {
  try { return WRAPPER_HOST(new URL(value).hostname.toLowerCase()); }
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

async function resolveOriginUrl(inputUrl) {
  const startedAt = process.hrtime.bigint();
  let current;
  try {
    current = new URL(inputUrl);
  } catch {
    throw new Error('Link không hợp lệ.');
  }

  if (current.protocol !== 'https:') throw new Error('Chỉ nhận link HTTPS.');
  const host = current.hostname.toLowerCase();
  if (SHOPEE_HOST(host)) return { url: unwrapShopeeDestination(current).toString(), durationMs: 0 };
  if (!WRAPPER_HOST(host)) throw new Error('Chỉ nhận link Shopee hoặc link bọc daoshopee.com.');

  // Resolve only the known wrapper, and inspect each redirect before following it.
  // This avoids letting user-supplied URLs turn the endpoint into an open fetch proxy.
  for (let hop = 0; hop < 5; hop += 1) {
    if (!WRAPPER_HOST(current.hostname.toLowerCase())) {
      throw new Error('Link bọc chuyển hướng tới domain không được hỗ trợ.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let response;
    try {
      response = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'TOSCHAFF-Link-Resolver/1.0' },
      });
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('Mở link bọc quá thời gian chờ.');
      throw new Error('Không mở được link bọc daoshopee.com.');
    } finally {
      clearTimeout(timeout);
    }

    const location = response.headers.get('location');
    try { await response.body?.cancel(); } catch {}
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      throw new Error('Link daoshopee.com không trả redirect tới link Shopee.');
    }

    let next;
    try {
      next = new URL(location, current);
    } catch {
      throw new Error('Link bọc trả về địa chỉ đích không hợp lệ.');
    }

    const nextHost = next.hostname.toLowerCase();
    if (SHOPEE_HOST(nextHost)) {
      if (next.protocol !== 'https:') next.protocol = 'https:';
      return { url: unwrapShopeeDestination(next).toString(), durationMs: elapsedMs(startedAt) };
    }
    if (next.protocol !== 'https:' || !WRAPPER_HOST(nextHost)) {
      throw new Error('Link bọc chuyển hướng tới domain không được hỗ trợ.');
    }
    current = next;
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
    const isWrapped = isWrapperUrl(url);
    const wrapperStartedAt = process.hrtime.bigint();
    if (isWrapped) {
      wrappedInputCount += 1;
      if (firstWrapperStartAt === null || wrapperStartedAt < firstWrapperStartAt) firstWrapperStartAt = wrapperStartedAt;
    }

    let resolved;
    try {
      resolved = await resolveOriginUrl(url);
    } catch (error) {
      wrapperResolveMs = isWrapped ? elapsedMs(wrapperStartedAt) : 0;
      return { url, resolvedUrl, subIds, error: error.message, wrapperResolveMs, shopeeApiMs: 0 };
    } finally {
      if (isWrapped) {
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
