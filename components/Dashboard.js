import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const DAY_MS = 86400000;
const toISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const shiftDay = (date, amount) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
const formatDate = (iso) => {
  if (!iso) return '—';
  const [year, month, day] = iso.split('-');
  return `${day}-${month}-${year}`;
};
const money = (value) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value || 0);
const integer = (value) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value || 0);
const percent = (value) => `${((value || 0) * 100).toFixed(2)}%`;
const timeText = (value) => {
  if (value == null || value === '') return 'chưa có';
  if (typeof value === 'number') {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * DAY_MS));
    return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(date);
  }
  const text = String(value);
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(.*))?$/);
  if (match) return `${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}-${match[3]}${match[4] ? ` ${match[4]}` : ''}`;
  return text;
};

export default function Dashboard() {
  const today = useMemo(() => new Date(), []);
  const [range, setRange] = useState(() => ({ start: toISO(today), end: toISO(today) }));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastFetched, setLastFetched] = useState(null);
  const autoSelectedLatest = useRef(false);

  const refresh = useCallback(async (currentRange = range) => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/dashboard?start=${currentRange.start}&end=${currentRange.end}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không tải được dashboard.');
      if (!autoSelectedLatest.current && !result.days.length && result.latestOrderDate && currentRange.start === toISO(today) && currentRange.end === toISO(today)) {
        autoSelectedLatest.current = true;
        setRange({ start: result.latestOrderDate, end: result.latestOrderDate });
        return;
      }
      autoSelectedLatest.current = true;
      setData(result);
      setLastFetched(new Date());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [range, today]);

  useEffect(() => { refresh(range); }, [range.start, range.end]);
  useEffect(() => {
    const timer = setInterval(() => refresh(range), 60_000);
    return () => clearInterval(timer);
  }, [refresh, range]);

  function preset(days) {
    const end = new Date();
    const start = days === 1 ? end : shiftDay(end, -(days - 1));
    setRange({ start: toISO(start), end: toISO(end) });
  }

  const stats = [
    { label: 'Đơn hàng', value: integer(data?.totals.orders), change: data?.changes.orders },
    { label: 'Giá trị đơn hàng', value: `${money(data?.totals.orderValue)} ₫`, change: data?.changes.orderValue },
    { label: 'Hoa hồng ước tính', value: `${money(data?.totals.estimatedCommission)} ₫`, change: data?.changes.estimatedCommission },
    { label: 'Tỉ lệ hoa hồng ước tính', value: percent(data?.totals.estimatedRate), change: data?.changes.estimatedRate },
  ];
  const chartMax = Math.max(1, ...(data?.days || []).map((day) => day.orders));

  return <section className="dashboard">
    <div className="dashboard-filter panel">
      <div className="date-controls">
        <strong>Thời gian dữ liệu</strong>
        <label><span>Từ ngày</span><input type="date" value={range.start} onChange={(event) => setRange((old) => ({ ...old, start: event.target.value }))} /></label>
        <span className="date-separator">đến</span>
        <label><span>Đến ngày</span><input type="date" value={range.end} onChange={(event) => setRange((old) => ({ ...old, end: event.target.value }))} /></label>
      </div>
      <div className="updated-note">Dữ liệu được cập nhật vào lúc <b>{timeText(data?.updatedAt)}</b>{lastFetched && <small> · đồng bộ web {lastFetched.toLocaleTimeString('vi-VN')}</small>}</div>
      <div className="preset-row">
        <button onClick={() => data?.latestOrderDate && setRange({ start: data.latestOrderDate, end: data.latestOrderDate })}>Ngày dữ liệu mới nhất</button>
        <button onClick={() => preset(1)}>Hôm nay</button>
        <button onClick={() => preset(7)}>7 ngày qua</button>
        <button onClick={() => preset(30)}>30 ngày qua</button>
        <button onClick={() => { const end = new Date(); setRange({ start: toISO(new Date(end.getFullYear(), end.getMonth(), 1)), end: toISO(end) }); }}>Tháng này</button>
        <button className="refresh-button" onClick={() => refresh()} disabled={loading}>{loading ? 'Đang tải…' : '↻ Làm mới'}</button>
      </div>
    </div>

    <div className="panel dashboard-main">
      <div className="section-heading"><h2>Chỉ số</h2><span>So với {data ? `${formatDate(data.previousStart)}${data.previousStart !== data.previousEnd ? ` — ${formatDate(data.previousEnd)}` : ''}` : 'kỳ trước'}</span></div>
      {error && <div className="dashboard-error" role="alert">{error}</div>}
      <div className={`metric-grid ${loading ? 'is-loading' : ''}`}>
        {stats.map((stat) => <article className={`metric-card ${stat.highlight ? 'metric-highlight' : ''}`} key={stat.label}>
          <div className="metric-label">{stat.label}</div>
          <div className="metric-value-row"><strong>{stat.value}</strong>{stat.change != null && <span className={`metric-change ${stat.change >= 0 ? 'positive' : 'negative'}`}>{stat.change >= 0 ? '+' : ''}{(stat.change * 100).toFixed(2)}%</span>}</div>
          {stat.change == null && <small className="metric-compare">so với kỳ trước</small>}
        </article>)}
      </div>
      <div className="chart-section">
        <div className="section-heading"><h2>Đơn hàng theo ngày</h2><span>{data?.days?.length || 0} ngày có dữ liệu</span></div>
        {data?.days?.length ? <div className="daily-chart" role="img" aria-label="Biểu đồ số đơn hàng theo ngày">
          {data.days.map((day) => <div className="chart-column" key={day.date} title={`${formatDate(day.date)}: ${integer(day.orders)} đơn`}>
            <span className="chart-value">{integer(day.orders)}</span>
            <div className="chart-bar-track"><i style={{ height: `${Math.max(3, (day.orders / chartMax) * 100)}%` }} /></div>
            <span className="chart-date">{day.date.slice(8, 10)}/{day.date.slice(5, 7)}</span>
          </div>)}
        </div> : <div className="empty-chart">{loading ? 'Đang tải dữ liệu…' : 'Không có đơn hàng phù hợp trong khoảng ngày này.'}</div>}
      </div>
    </div>
      <div className="chart-section">
        <div className="section-heading"><h2>Hoa hồng ước tính theo ngày</h2><span>Tổng hoa hồng sản phẩm</span></div>
        {data?.days?.length ? <div className="daily-chart commission-chart" role="img" aria-label="Biểu đồ hoa hồng ước tính theo ngày">
          {data.days.map((day) => <div className="chart-column" key={day.date} title={`${formatDate(day.date)}: ${money(day.estimatedCommission)} ₫`}>
            <span className="chart-value">{money(day.estimatedCommission)}</span>
            <div className="chart-bar-track"><i style={{ height: `${Math.max(3, (day.estimatedCommission / Math.max(1, ...data.days.map((item) => item.estimatedCommission))) * 100)}%` }} /></div>
            <span className="chart-date">{day.date.slice(8, 10)}/{day.date.slice(5, 7)}</span>
          </div>)}
        </div> : <div className="empty-chart">{loading ? 'Đang tải dữ liệu…' : 'Không có dữ liệu trong khoảng ngày này.'}</div>}
      </div>
    </div>
    <div className="transparency-links"><span>Dữ liệu nguồn: Google Sheet</span><a href="https://docs.google.com/spreadsheets/d/1f3hUvWaA9QM3T0WWjPX2cgPEXMesmmDIUX90UqBU1vY/edit?gid=0#gid=0" target="_blank" rel="noreferrer">Mở Conversion Report ↗</a></div>
    <p className="dashboard-footnote">Đã loại các dòng có trạng thái “Đã hủy”. Tỉ lệ hoa hồng = tổng hoa hồng ước tính ÷ tổng giá trị đơn hàng.</p>
  </section>;
}
