import { clearAdminSessionCookie, createAdminSessionCookie, isAdminAuthenticated, validateAdminCode } from '../../lib/admin-auth';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');

  if (req.method === 'GET') {
    return res.status(200).json({ authenticated: isAdminAuthenticated(req) });
  }

  if (req.method === 'POST') {
    if (!process.env.ADMIN_ACCESS_CODE) {
      return res.status(503).json({ error: 'Mã quản trị chưa được cấu hình trên Vercel.' });
    }
    if (!validateAdminCode(req.body?.code)) {
      return res.status(401).json({ error: 'Mã quản trị chưa đúng.' });
    }
    res.setHeader('Set-Cookie', createAdminSessionCookie());
    return res.status(200).json({ authenticated: true });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearAdminSessionCookie());
    return res.status(200).json({ authenticated: false });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return res.status(405).json({ error: 'Chỉ hỗ trợ GET, POST và DELETE.' });
}
