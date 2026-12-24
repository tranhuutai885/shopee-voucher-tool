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
    try {
      const parsed = new URL(url);
      if (!['shopee.vn', 'www.shopee.vn', 's.shopee.vn', 'shope.ee'].includes(parsed.hostname.toLowerCase())) {
        throw new Error('Chỉ nhận link Shopee Việt Nam.');
      }
      const ids = [env.SUB_ID1, ...(Array.isArray(item.subIds) ? item.subIds : [])];
      return { url, shortLink: await createShortLink(url, ids, env) };
    } catch (error) {
      return { url, error: error.message };
    }
  }));
  return res.status(200).json({ results });
}
