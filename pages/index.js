import Head from 'next/head';
import { useMemo, useState } from 'react';

const urlPattern = /https?:\/\/[^\s<>"'`]+/gi;
const trimUrl = (value) => value.replace(/[),.;!?\]}]+$/g, '');

export default function Home() {
  const [tab, setTab] = useState('text');
  const [text, setText] = useState('');
  const [bulk, setBulk] = useState('');
  const [subs, setSubs] = useState(['', '', '', '']);
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const urls = useMemo(() => [...new Set((tab === 'text' ? text : bulk).match(urlPattern)?.map(trimUrl) || [])], [text, bulk, tab]);
  const updateSub = (index, value) => setSubs((old) => old.map((item, i) => i === index ? value : item));

  async function convert() {
    setBusy(true); setMessage(''); setOutput('');
    try {
      const response = await fetch('/api/shortlink', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, subId2: subs[0], subId3: subs[1], subId4: subs[2], subId5: subs[3] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Không thể tạo shortlink.');
      const mapping = new Map(data.results.map((item) => [item.url, item]));
      if (tab === 'text') {
        let index = 0;
        const converted = text.replace(urlPattern, (matched) => {
          const clean = trimUrl(matched); const result = mapping.get(clean) || mapping.get(matched); index++;
          return result?.shortLink ? matched.replace(clean, result.shortLink) : matched;
        });
        setOutput(converted);
      } else {
        setOutput(data.results.map((item) => item.shortLink ? `${item.url}\t${item.shortLink}` : `${item.url}\t❌ ${item.error}`).join('\n'));
      }
      const failed = data.results.filter((item) => item.error).length;
      setMessage(failed ? `Xong ${data.results.length - failed}/${data.results.length} link; ${failed} link lỗi.` : `Đã chuyển ${data.results.length} link.`);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(output); setMessage('Đã copy kết quả.'); }
    catch { setMessage('Trình duyệt không cho phép copy tự động; hãy chọn và copy nội dung.'); }
  }

  return <>
    <Head><title>Chuyển Link Shopee Affiliate</title><meta name="description" content="Chuyển link Shopee thành shortlink affiliate của bạn." /><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
    <main className="page">
      <header className="top"><div className="mark"><span className="bag">S</span><span>LINK<span className="accent">AFF</span></span></div><span className="top-note">SHOPEE AFFILIATE TOOL</span></header>
      <section className="hero"><div className="eyebrow"><i /> CÔNG CỤ CHUYỂN LINK SHOPEE</div><h1>Link của bạn,<br/><em>affiliate của bạn.</em></h1><p>Dán nội dung hoặc nhập nhiều link Shopee để tạo shortlink affiliate kèm SubID.</p></section>
      <section className="card">
        <div className="tabs"><button className={tab === 'text' ? 'active' : ''} onClick={() => { setTab('text'); setOutput(''); }}>Chuyển đoạn văn bản</button><button className={tab === 'bulk' ? 'active' : ''} onClick={() => { setTab('bulk'); setOutput(''); }}>Tạo hàng loạt</button></div>
        <div className="fields"><label>SubID 1 <input value="Cố định bởi quản trị viên" disabled /></label>{subs.map((value, i) => <label key={i}>SubID {i + 2} <input value={value} onChange={(e) => updateSub(i, e.target.value)} placeholder={`Nhập SubID ${i + 2} (không bắt buộc)`} /></label>)}</div>
        <label className="area-label">{tab === 'text' ? 'NỘI DUNG CÓ CHỨA LINK SHOPEE' : 'LINK SHOPEE — MỖI LINK MỘT DÒNG'}</label>
        <textarea className="input-area" value={tab === 'text' ? text : bulk} onChange={(e) => tab === 'text' ? setText(e.target.value) : setBulk(e.target.value)} placeholder={tab === 'text' ? 'Dán đoạn văn bản tại đây…\nVí dụ: Deal hôm nay https://shopee.vn/...' : 'https://shopee.vn/...\nhttps://s.shopee.vn/...'} />
        <div className="meta-row"><span>{urls.length} link được nhận diện</span><button className="convert" onClick={convert} disabled={!urls.length || busy}>{busy ? 'Đang tạo link…' : '✦  Chuyển đổi link'}</button></div>
        {message && <div className="notice" role="status">{message}</div>}
        {output && <><div className="result-head"><b>KẾT QUẢ</b><button onClick={copy}>▣ Copy</button></div><textarea className="output-area" readOnly value={output}/></>}
        <p className="privacy">Link được gửi trực tiếp tới Shopee Affiliate API. Secret key chỉ được lưu phía máy chủ.</p>
      </section>
      <footer>LINKAFF · Công cụ nội bộ cho Shopee Affiliate</footer>
    </main>
  </>;
}
