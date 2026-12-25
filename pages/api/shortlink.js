const API_URL = 'https://open-api.affiliate.shopee.vn/graphql';

function signature(appId, timestamp, payload, secret) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(`${appId}${timestamp}${payload}${secret}`).digest('hex');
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
  const results = await Promise.all(items.map(async (item) => {
    const url = String(item?.url || '').trim();
    const subIds = Array.isArray(item?.subIds) ? item.subIds.map((id) => String(id || '').trim()) : [];
    try {
      const parsed = new URL(url);
      if (!['shopee.vn', 'www.shopee.vn', 's.shopee.vn', 'shope.ee'].includes(parsed.hostname.toLowerCase())) {
        throw new Error('Chỉ nhận link Shopee Việt Nam.');
      }
      const ids = [env.SUB_ID1, ...subIds];
      return { url, subIds, shortLink: await createShortLink(url, ids, env) };
    } catch (error) {
      return { url, subIds, error: error.message };
    }
  }));

  let auditLogged = false;
  const gatewayUrl = env.DASHBOARD_GATEWAY_URL;
  const gatewayToken = env.DASHBOARD_GATEWAY_TOKEN;
  if (gatewayUrl && gatewayToken) {
    try {
      const crypto = require('crypto');
      const requestId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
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
      auditLogged = logResponse.ok && logResult?.ok === true;
      if (!auditLogged) console.error('Central KOC activity log rejected request', logResponse.status);
    } catch (error) {
      console.error('Central KOC activity log failed', error);
    }
  } else {
    console.error('Central KOC activity log is not configured');
  }
  return res.status(200).json({ results, auditLogged });
}
