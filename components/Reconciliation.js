import { useCallback, useEffect, useMemo, useState } from 'react';

const toISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const shiftDay = (date, amount) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
const dateLabel = (iso) => {
  if (!iso) return '—';
  const [year, month, day] = iso.split('-');
  return `${day}-${month}-${year}`;
};
const money = (value) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value || 0);
const statusText = {
  awaiting_reconciliation: 'Chưa có mã đối soát',
  awaiting_data: 'Đang chờ dữ liệu Shopee',
  awaiting_payment: 'Đã đối soát, đang chờ thanh toán',
  paid: 'Đã thanh toán',
};

export default function Reconciliation() {
  const now = useMemo(() => new Date(), []);
  const [range, setRange] = useState(() => ({ start: toISO(shiftDay(now, -29)), end: toISO(now) }));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [lastFetched, setLastFetched] = useState(null);

  const refresh = useCallback(async (currentRange = range) => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/reconciliation?start=${currentRange.start}&end=${currentRange.end}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Không tải được đối soát.');
      setRows(result.rows || []);
      setLastFetched(new Date());
      setSelected(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { refresh(range); }, [range.start, range.end]);
  useEffect(() => {
    const timer = setInterval(() => refresh(range), 60_000);
    return () => clearInterval(timer);
  }, [refresh, range]);

  function preset(days) {
    const end = new Date();
    const start = days === 'all' ? new Date(2000, 0, 1) : days === 'month' ? new Date(end.getFullYear(), end.getMonth(), 1) : shiftDay(end, -(days - 1));
    setRange({ start: toISO(start), end: toISO(end) });
  }

  const visibleRows = rows.filter((row) => {
    const matchesStatus = statusFilter === 'all' || row.status === statusFilter;
    const needle = query.trim().toLowerCase();
    const matchesQuery = !needle || String(row.reconciliationId || '').toLowerCase().includes(needle);
    return matchesStatus && matchesQuery;
  });

  const summary = rows.reduce((result, row) => {
    if (row.status === 'awaiting_reconciliation' || row.status === 'awaiting_data') result.waitingCount++;
    if (row.status === 'awaiting_payment' && row.netCommissionAfterFee != null) {
      result.awaitingAmount += row.netCommissionAfterFee;
      result.awaitingCount++;
    }
    if (row.status === 'paid' && row.netCommissionAfterFee != null) result.paidAmount += row.netCommissionAfterFee;
    if (row.needsReview) result.reviewCount++;
    return result;
  }, { waitingCount: 0, awaitingCount: 0, awaitingAmount: 0, paidAmount: 0, reviewCount: 0 });

  const sourceUrl = (row) => `https://docs.google.com/spreadsheets/d/1f3hUvWaA9QM3T0WWjPX2cgPEXMesmmDIUX90UqBU1vY/edit?gid=719942894#gid=719942894&range=A${row.sourceRow}:H${row.sourceRow}`;

  return <section className="reconciliation">
    <div className="recon-intro">
      <div><h1>Đối soát & thanh toán</h1><p>Theo dõi từng kỳ từ lúc Shopee hoàn thành hoa hồng đến khi Tosch thanh toán.</p></div>
      <div className="recon-source">Nguồn: Google Sheet <b>Đối soát_ID_List</b><small>{lastFetched ? `Web đồng bộ lúc ${lastFetched.toLocaleTimeString('vi-VN')}` : 'Tự làm mới mỗi phút'}</small></div>
    </div>

    <div className="recon-filter panel">
      <div className="date-controls">
        <strong>Thời gian hoa hồng hoàn thành</strong>
        <label><span>Từ ngày</span><input type="date" value={range.start} onChange={(event) => setRange((old) => ({ ...old, start: event.target.value }))} /></label>
        <span className="date-separator">đến</span>
        <label><span>Đến ngày</span><input type="date" value={range.end} onChange={(event) => setRange((old) => ({ ...old, end: event.target.value }))} /></label>
      </div>
      <div className="recon-presets"><button onClick={() => preset(30)}>30 ngày</button><button onClick={() => preset('month')}>Tháng này</button><button onClick={() => preset('all')}>Tất cả</button><button onClick={() => refresh()} disabled={loading}>↻ Làm mới</button></div>
    </div>

    <a className="source-sheet-link" href="https://docs.google.com/spreadsheets/d/1f3hUvWaA9QM3T0WWjPX2cgPEXMesmmDIUX90UqBU1vY/edit?gid=1379170315#gid=1379170315" target="_blank" rel="noreferrer">Mở Google Sheet Đối soát ↗</a>
    {error && <div className="dashboard-error" role="alert">{error}</div>}
    <div className={`recon-summary ${loading ? 'is-loading' : ''}`}>
      <article className="panel recon-stat"><span>Kỳ chưa hoàn tất</span><strong>{summary.waitingCount}</strong><small>Chưa có mã hoặc đang chờ dữ liệu Shopee</small></article>
      <article className="panel recon-stat"><span>Đã đối soát, đang chờ thanh toán</span><strong>{money(summary.awaitingAmount)} ₫</strong><small>{summary.awaitingCount} kỳ có số tiền sau phí</small></article>
      <article className="panel recon-stat"><span>Đã thanh toán</span><strong>{money(summary.paidAmount)} ₫</strong><small>Cộng từ các kỳ đã có dữ liệu</small></article>
    </div>

    {summary.reviewCount > 0 && <div className="recon-review">Có {summary.reviewCount} kỳ được đánh dấu đã thanh toán nhưng chưa có dữ liệu Shopee; Tosch cần kiểm tra lại.</div>}

    <div className="panel recon-table-panel">
      <div className="recon-table-head"><div><h2>Các kỳ đối soát</h2><span>{visibleRows.length} kỳ trong bộ lọc</span></div>
        <div className="recon-table-controls"><input aria-label="Tìm mã đối soát" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm mã đối soát" /><select aria-label="Lọc trạng thái" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">Tất cả trạng thái</option><option value="awaiting_reconciliation">Chưa có mã đối soát</option><option value="awaiting_data">Đang chờ dữ liệu Shopee</option><option value="awaiting_payment">Đã đối soát, đang chờ thanh toán</option><option value="paid">Đã thanh toán</option></select></div>
      </div>
      <div className="recon-table-wrap"><table className="recon-table"><thead><tr><th>Hoa hồng hoàn thành</th><th>Ngày đối soát</th><th>Mã đối soát</th><th>Dữ liệu Shopee</th><th>Hoa hồng sau phí sàn</th><th>Ngày thanh toán dự kiến</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        {visibleRows.map((row) => <tr key={row.sourceRow}>
          <td>{dateLabel(row.completionDate)}</td>
          <td>{dateLabel(row.reconciliationDate)}</td>
          <td className="recon-id">{row.reconciliationId || '—'}</td>
          <td>{row.dataReady ? <span className="data-pill ready">Đã có</span> : <span className="data-pill pending">Đang chờ</span>}</td>
          <td className="recon-money">{row.netCommissionAfterFee == null ? 'Chưa có số liệu' : `${money(row.netCommissionAfterFee)} ₫`}</td>
          <td>{dateLabel(row.expectedPaymentDate)}</td>
          <td><span className={`status-pill status-${row.status}`}>{statusText[row.status]}</span></td>
          <td><button className="recon-detail-button" onClick={() => setSelected(row)}>Chi tiết</button></td>
        </tr>)}
        {!visibleRows.length && <tr><td colSpan="8" className="recon-empty">{loading ? 'Đang tải dữ liệu…' : 'Không có kỳ đối soát trong bộ lọc này.'}</td></tr>}
      </tbody></table></div>
      <p className="recon-footnote">“Ngày thanh toán dự kiến” là ngày ghi trong Sheet. Trạng thái thanh toán phản ánh cột “Tosch đã thanh toán”.</p>
    </div>

    {selected && <div className="detail-backdrop" role="presentation" onClick={() => setSelected(null)}><aside className="recon-detail" role="dialog" aria-modal="true" aria-label="Chi tiết kỳ đối soát" onClick={(event) => event.stopPropagation()}>
      <button className="detail-close" onClick={() => setSelected(null)} aria-label="Đóng">×</button>
      <div className="recon-kicker">CHI TIẾT KỲ ĐỐI SOÁT</div><h2>{dateLabel(selected.completionDate)}</h2>
      <div className={`status-pill status-${selected.status}`}>{statusText[selected.status]}</div>
      <dl><dt>Ngày hoa hồng hoàn thành</dt><dd>{dateLabel(selected.completionDate)}</dd><dt>Ngày đối soát</dt><dd>{dateLabel(selected.reconciliationDate)}</dd><dt>Mã đối soát</dt><dd className="detail-code">{selected.reconciliationId || 'Chưa có mã'}</dd><dt>Dữ liệu Shopee</dt><dd>{selected.dataReady ? 'Đã có' : 'Đang chờ'}</dd><dt>Hoa hồng sản phẩm sau phí sàn</dt><dd>{selected.netCommissionAfterFee == null ? 'Chưa có số liệu' : `${money(selected.netCommissionAfterFee)} ₫`}</dd><dt>Ngày thanh toán dự kiến</dt><dd>{dateLabel(selected.expectedPaymentDate)}</dd><dt>Tosch đã thanh toán</dt><dd>{selected.paid ? 'Có' : 'Chưa'}</dd></dl>
      <a className="open-source-button" href={sourceUrl(selected)} target="_blank" rel="noreferrer">Mở dòng raw trong Google Sheet ↗</a>
      <p className="detail-note">Chi tiết hiển thị theo hàng {selected.sourceRow} của tab Đối soát_ID_List.</p>
    </aside></div>}
  </section>;
}
