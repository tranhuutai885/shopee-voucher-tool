import Head from 'next/head';
import { useEffect, useMemo, useState } from 'react';
import Dashboard from '../components/Dashboard';
import Reconciliation from '../components/Reconciliation';
import Payment from '../components/Payment';
import PaymentPolicy from '../components/PaymentPolicy';

const urlPattern = /https?:\/\/[^\s<>"'`]+/gi;
const trimUrl = (value) => value.replace(/[),.;!?>\]}]+$/g, '');
const emptyRow = () => ({ url: '', subIds: ['', '', '', ''] });
const getErrorDetails = (results) => results.filter((item) => item.error).map((item) => ({ url: item.url || '(không có URL)', reason: item.error }));

export default function Home() {
  const [tab, setTab] = useState('text');
  const [text, setText] = useState('');
  const [rows, setRows] = useState([emptyRow()]);
  const [subId1, setSubId1] = useState('Đang tải…');
  const [textSubs, setTextSubs] = useState(['', '', '', '']);
  const [output, setOutput] = useState('');
  const [outputHasErrors, setOutputHasErrors] = useState(false);
  const [errorDetails, setErrorDetails] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [adminChecked, setAdminChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminCode, setAdminCode] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminError, setAdminError] = useState('');

  useEffect(() => {
    fetch('/api/shortlink').then((res) => res.json()).then((data) => {
      if (data.subId1) setSubId1(data.subId1);
      else setSubId1('Chưa cấu hình');
    }).catch(() => setSubId1('Không tải được'));
    fetch('/api/admin-session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => setIsAdmin(data.authenticated === true))
      .catch(() => setIsAdmin(false))
      .finally(() => setAdminChecked(true));
  }, []);

  async function loginAdmin(event) {
    event.preventDefault();
    setAdminBusy(true);
    setAdminError('');
    try {
      const response = await fetch('/api/admin-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: adminCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Không đăng nhập được.');
      setIsAdmin(true);
      setAdminCode('');
      setShowAdminLogin(false);
      setTab('dashboard');
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setAdminBusy(false);
    }
  }

  async function logoutAdmin() {
    await fetch('/api/admin-session', { method: 'DELETE' }).catch(() => {});
    setIsAdmin(false);
    setTab('text');
    setOutput('');
  }

  const textUrls = useMemo(() => [...new Set((text.match(urlPattern) || []).map(trimUrl))], [text]);
  const bulkUrls = rows.filter((row) => row.url.trim());
  const count = tab === 'text' ? textUrls.length : bulkUrls.length;
  const updateTextSub = (index, value) => setTextSubs((old) => old.map((item, i) => i === index ? value : item));
  const updateRowUrl = (index, url) => setRows((old) => old.map((row, i) => i === index ? { ...row, url } : row));
  const updateRowSub = (rowIndex, subIndex, value) => setRows((old) => old.map((row, i) => i === rowIndex ? { ...row, subIds: row.subIds.map((id, j) => j === subIndex ? value : id) } : row));

  async function convert() {
    const clickStartedAt = performance.now();
    const items = tab === 'text'
      ? textUrls.map((url) => ({ url, subIds: textSubs }))
      : bulkUrls.map((row) => ({ url: row.url.trim(), subIds: row.subIds }));
    setBusy(true); setMessage(''); setOutput(''); setOutputHasErrors(false); setErrorDetails([]);
    try {
      const response = await fetch('/api/shortlink', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, mode: tab, originalText: tab === 'text' ? text : '' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Không thể tạo shortlink.');
      const results = Array.isArray(data.results) ? data.results : [];
      if (!results.length) throw new Error('API không trả kết quả cho các link đã gửi.');
      const clientClickToResponseMs = Math.round(performance.now() - clickStartedAt);
      const mapping = new Map(results.map((item) => [item.url, item]));
      const failed = results.filter((item) => item.error).length;
      setErrorDetails(getErrorDetails(results));
      setOutputHasErrors(failed > 0);
      let convertedOutput;
      if (tab === 'text') {
        const convertedText = text.replace(urlPattern, (matched) => {
          const clean = trimUrl(matched); const result = mapping.get(clean) || mapping.get(matched);
          return result?.shortLink ? matched.replace(clean, result.shortLink) : matched;
        });
        convertedOutput = convertedText;
      } else {
        convertedOutput = results.map((item) => `${item.url}\t${item.shortLink || item.url}`).join('\n');
      }
      setOutput(convertedOutput.trim());
      setMessage(`${failed ? `Xong ${results.length - failed}/${results.length} link; ${failed} link lỗi. Chi tiết bên dưới.` : `Đã chuyển ${results.length} link.`}${data.auditLogged === false ? ' CẢNH BÁO: chưa lưu được log QC, báo Tosch giúp mình.' : ''}`);
      if (data.auditQueued && data.requestId && data.timings) {
        // Best-effort write: don't make the user wait for the timing update.
        fetch('/api/shortlink/timing', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: data.requestId,
            clientClickToResponseMs,
            wrapperResolveWallMs: data.timings.wrapperResolveWallMs,
            shopeeApiWallMs: data.timings.shopeeApiWallMs,
          }),
        }).then((timingResponse) => {
          if (!timingResponse.ok) console.error('Could not save conversion timing.');
        }).catch((error) => console.error('Could not save conversion timing.', error));
      }
    } catch (error) {
      const failedItems = items.map((item) => ({ url: item.url, error: error.message }));
      if (!failedItems.length) failedItems.push({ url: '', error: error.message });
      const unchangedContent = tab === 'text' ? text : items.map((item) => item.url).join('\n');
      setOutput(unchangedContent.trim());
      setErrorDetails(getErrorDetails(failedItems));
      setOutputHasErrors(true);
      setMessage(error.message);
    }
    finally { setBusy(false); }
  }

  async function pasteText() {
    try {
      const clipboardText = await navigator.clipboard.readText();
      if (!clipboardText) return setMessage('Clipboard đang trống.');
      setText((current) => current ? `${current}\n${clipboardText}` : clipboardText);
      setMessage('Đã dán nội dung từ clipboard.');
    } catch {
      setMessage('Trình duyệt chưa cho phép đọc clipboard. Hãy cấp quyền hoặc dán bằng phím tắt.');
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(output); setMessage('Đã copy kết quả.'); }
    catch { setMessage('Hãy chọn nội dung kết quả rồi copy.'); }
  }

  return <>
    <Head><title>TOSCHAFF · Chuyển Link Shopee</title><meta name="description" content="Chuyển link Shopee thành shortlink affiliate của bạn." /><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
    <main className={`page ${['dashboard', 'reconciliation', 'payment'].includes(tab) ? 'dashboard-page' : ''}`}>
      <header className="top">
        <div className="mark"><span className="bag">S</span><span>TOSCH<span className="accent">AFF</span></span></div>
        <div className="admin-access">
          {!adminChecked ? <span className="admin-checking">Đang kiểm tra quyền…</span> : isAdmin ? <><span className="admin-badge">Quản trị</span><button className="admin-trigger" onClick={logoutAdmin}>Đăng xuất</button></> : <button className="admin-trigger" onClick={() => { setAdminError(''); setShowAdminLogin(true); }}>Doletoanco · Đăng nhập</button>}
        </div>
      </header>
      {!['dashboard', 'reconciliation', 'payment'].includes(tab) && <section className="hero"><div className="eyebrow"><i /> CÔNG CỤ CHUYỂN LINK SHOPEE</div><h1>Link của bạn,<br/><em>affiliate của bạn.</em></h1><p>Dán nội dung hoặc nhập nhiều link Shopee để tạo shortlink affiliate kèm SubID.</p></section>}
      <section className={`card ${['dashboard', 'reconciliation', 'payment'].includes(tab) ? 'dashboard-shell' : ''}`}>
        <div className="tabs"><button className={tab === 'text' ? 'active' : ''} onClick={() => { setTab('text'); setOutput(''); setMessage(''); setErrorDetails([]); }}>Chuyển đoạn văn bản</button><button className={tab === 'bulk' ? 'active' : ''} onClick={() => { setTab('bulk'); setOutput(''); setMessage(''); setErrorDetails([]); }}>Tạo hàng loạt</button>{isAdmin && <><button className={tab === 'dashboard' ? 'active' : ''} onClick={() => { setTab('dashboard'); setOutput(''); setMessage(''); setErrorDetails([]); }}>Dashboard</button><button className={tab === 'reconciliation' ? 'active' : ''} onClick={() => { setTab('reconciliation'); setOutput(''); setMessage(''); setErrorDetails([]); }}>Đối soát</button><button className={tab === 'payment' ? 'active' : ''} onClick={() => { setTab('payment'); setOutput(''); setMessage(''); setErrorDetails([]); }}>Thanh toán</button></>}</div>
        {isAdmin && tab === 'dashboard' && <Dashboard />}
        {isAdmin && tab === 'reconciliation' && <><PaymentPolicy /><Reconciliation /></>}
        {isAdmin && tab === 'payment' && <Payment />}
        {!['dashboard', 'reconciliation', 'payment'].includes(tab) && <>
        <div className="fields"><label>SubID 1 <input value={subId1} disabled /></label>{tab === 'text' && textSubs.map((value, i) => <label key={i}>SubID {i + 2} <input value={value} onChange={(e) => updateTextSub(i, e.target.value)} placeholder={`Nhập SubID ${i + 2} (không bắt buộc)`} /></label>)}</div>
        {tab === 'text' ? <><label className="area-label">NỘI DUNG CÓ CHỨA LINK SHOPEE</label><div className="paste-area-wrap"><textarea className="input-area" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Dán đoạn văn bản tại đây…\nVí dụ: Deal hôm nay https://shopee.vn/...'} /><button className="paste-button" onClick={pasteText}>▣ Paste</button></div></> : <>
          <div className="bulk-head"><label className="area-label">DANH SÁCH LINK VÀ SUBID RIÊNG TỪNG DÒNG</label><button className="add-row" onClick={() => setRows((old) => [...old, emptyRow()])}>＋ Thêm dòng</button></div>
          <p className="table-hint">Có thể dán nhiều link vào ô bên dưới để tự tạo dòng; sau đó điền SubID 2–5 cho từng link.</p>
          <div className="table-wrap"><table><thead><tr><th>Shopee link</th><th>ID1</th><th>ID2</th><th>ID3</th><th>ID4</th><th>ID5</th><th></th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><td><input className="url-cell" value={row.url} onChange={(e) => updateRowUrl(index, e.target.value)} placeholder="https://shopee.vn/..." /></td><td><input className="fixed-cell" value={subId1} disabled /></td>{row.subIds.map((id, subIndex) => <td key={subIndex}><input value={id} onChange={(e) => updateRowSub(index, subIndex, e.target.value)} placeholder={`ID${subIndex + 2}`} /></td>)}<td><button className="remove-row" title="Xóa dòng" onClick={() => setRows((old) => old.length === 1 ? [emptyRow()] : old.filter((_, i) => i !== index))}>×</button></td></tr>)}</tbody></table></div>
        </>}
        <p className="audit-notice">Tosch lưu nội dung/link, SubID và kết quả tạo link để đối soát và kiểm soát chất lượng.</p>
        <div className="meta-row"><span>{count} link được nhận diện</span><button className="convert" onClick={convert} disabled={!count || busy}>{busy ? 'Đang tạo link…' : '✦  Chuyển đổi link'}</button></div>
        {message && <div className={`notice${outputHasErrors ? ' notice-error' : ''}`} role="status"><div>{message}</div>{errorDetails.length > 0 && <div className="notice-error-details"><b>Link cần kiểm tra</b>{errorDetails.map((item, index) => <div key={`${item.url}-${index}`}><span>{index + 1}. {item.url}</span><span>Lý do: {item.reason}</span></div>)}</div>}</div>}
        {output && <><div className={`result-head${outputHasErrors ? ' result-head-error' : ''}`}><b>KẾT QUẢ</b><button onClick={copy}>▣ Copy</button></div><textarea className={`output-area${outputHasErrors ? ' output-area-error' : ''}`} readOnly value={output}/></>}
        </>}
      </section>
      <footer>TOSCHAFF · Công cụ nội bộ</footer>
    </main>
    {showAdminLogin && <div className="admin-backdrop" role="presentation" onClick={() => setShowAdminLogin(false)}><section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-dialog-title" onClick={(event) => event.stopPropagation()}>
      <button className="admin-close" onClick={() => setShowAdminLogin(false)} aria-label="Đóng">×</button>
      <span className="admin-dialog-kicker">KHU VỰC QUẢN TRỊ</span>
      <h2 id="admin-dialog-title">Đăng nhập Doletoanco</h2>
      <p>Nhập mã quản trị để mở Dashboard, Đối soát và Thanh toán.</p>
      <form onSubmit={loginAdmin}>
        <label htmlFor="admin-code">Mã quản trị</label>
        <input id="admin-code" type="password" autoComplete="current-password" value={adminCode} onChange={(event) => setAdminCode(event.target.value)} autoFocus required />
        {adminError && <div className="admin-error" role="alert">{adminError}</div>}
        <button className="admin-submit" type="submit" disabled={adminBusy || !adminCode}>{adminBusy ? 'Đang xác thực…' : 'Mở quyền quản trị'}</button>
      </form>
    </section></div>}
  </>;
}
