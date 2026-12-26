export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  const env = process.env;
  if (!env.DASHBOARD_GATEWAY_URL || !env.DASHBOARD_GATEWAY_TOKEN) {
    return res.status(503).json({ ok: false, error: 'QC gateway is not configured.' });
  }

  const requestId = String(req.body?.requestId || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    return res.status(400).json({ ok: false, error: 'Invalid requestId.' });
  }

  const duration = (value, allowBlank = false) => {
    if (allowBlank && (value === null || value === undefined || value === '')) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= 600000
      ? Math.round(number)
      : null;
  };

  const timings = {
    clientClickToResponseMs: duration(req.body?.clientClickToResponseMs),
    wrapperResolveWallMs: duration(req.body?.wrapperResolveWallMs, true),
    shopeeApiWallMs: duration(req.body?.shopeeApiWallMs),
  };
  if (timings.clientClickToResponseMs === null || timings.shopeeApiWallMs === null ||
      (req.body?.wrapperResolveWallMs != null && timings.wrapperResolveWallMs === null)) {
    return res.status(400).json({ ok: false, error: 'Invalid timing values.' });
  }

  try {
    const gatewayUrl = new URL(env.DASHBOARD_GATEWAY_URL);
    gatewayUrl.searchParams.set('token', env.DASHBOARD_GATEWAY_TOKEN);
    const response = await fetch(gatewayUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_shortlink_timing', requestId, timings }),
    });
    const data = await response.json();
    if (!response.ok || data?.ok !== true) {
      return res.status(502).json({ ok: false, error: data?.error || 'Could not update timing log.' });
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Shortlink timing update failed', error);
    return res.status(502).json({ ok: false, error: 'Could not update timing log.' });
  }
}
