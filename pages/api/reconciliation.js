import { isAdminAuthenticated } from '../../lib/admin-auth';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Chỉ hỗ trợ GET.' });
  if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Cần đăng nhập quản trị để xem Đối soát.' });

  const start = String(req.query.start || '');
  const end = String(req.query.end || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    return res.status(400).json({ error: 'Khoảng ngày không hợp lệ.' });
  }

  const gatewayUrl = process.env.DASHBOARD_GATEWAY_URL;
  const token = process.env.DASHBOARD_GATEWAY_TOKEN;
  if (!gatewayUrl || !token) {
    return res.status(503).json({ error: 'Tab đối soát chưa được cấu hình Apps Script gateway.' });
  }

  try {
    const url = new URL(gatewayUrl);
    url.searchParams.set('token', token);
    url.searchParams.set('view', 'reconciliation');
    url.searchParams.set('start', start);
    url.searchParams.set('end', end);

    const response = await fetch(url.toString(), { redirect: 'follow' });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      console.error('Apps Script reconciliation gateway error', response.status, data.error);
      return res.status(502).json({ error: data.error || 'Không tải được dữ liệu đối soát.' });
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error('Reconciliation gateway request failed', error);
    return res.status(503).json({ error: 'Không gọi được Apps Script gateway. Kiểm tra URL deployment.' });
  }
}
