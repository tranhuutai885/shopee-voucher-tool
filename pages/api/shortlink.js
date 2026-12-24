const API_URL = 'https://open-api.affiliate.shopee.vn/graphql';

function signature(appId, timestamp, payload, secret) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(`${appId}${timestamp}${payload}${secret}`).digest('hex');
}

function graphqlString(value) {
  return JSON.stringify(String(value));
}

async function createShortLink(originUrl, subIds, env) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const ids = subIds.map((id) => String(id || '').trim()).filter(Boolean);
  const subPart = ids.length ? `, subIds:[${ids.map(graphqlString).join(',')}]` : '';
  const query = `mutation { generateShortLink(input:{originUrl:${graphqlString(originUrl)}${subPart}}){ shortLink } }`;
  const payload = JSON.stringify({ query });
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
  if (req.method !== 'POST') return res.status(405).json({ error: 'Chỉ hỗ trợ POST.' });
  const env = process.env;
  if (!env.APP_ID || !env.SECRET_KEY || !env.SUB_ID1) {
    return res.status(503).json({ error: 'Admin cần cấu hình APP_ID, SECRET_KEY và SUB_ID1 trong Vercel Environment Variables.' });
  }
  const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
  if (!urls.length || urls.length > 50) return res.status(400).json({ error: 'Gửi từ 1 đến 50 link mỗi lần.' });
  const userSubIds = [req.body.subId2, req.body.subId3, req.body.subId4, req.body.subId5];
  const subIds = [env.SUB_ID1, ...userSubIds];
  const results = await Promise.all(urls.map(async (url) => {
    try {
      const clean = String(url || '').trim();
      const parsed = new URL(clean);
      if (!['shopee.vn', 'www.shopee.vn', 's.shopee.vn', 'shope.ee'].includes(parsed.hostname.toLowerCase())) {
        throw new Error('Chỉ nhận link Shopee Việt Nam.');
      }
      return { url: clean, shortLink: await createShortLink(clean, subIds, env) };
    } catch (error) {
      return { url: String(url || ''), error: error.message };
    }
  }));
  return res.status(200).json({ results });
}
