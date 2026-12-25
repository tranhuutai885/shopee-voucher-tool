import PaymentPolicy from './PaymentPolicy';

export default function Payment() {
  return <section className="payment-page">
    <PaymentPolicy />
    <div className="payment-coming panel">
      <div className="build-illustration" aria-hidden="true">
        <span className="build-spark spark-one">✦</span>
        <span className="build-spark spark-two">✧</span>
        <span className="build-orbit"><span>⚙</span></span>
        <span className="build-worker">👷🏻‍♀️</span>
        <span className="build-base" />
      </div>
      <span className="coming-soon-label"><i /> COMING SOON</span>
      <h1>Tính năng thanh toán đang được xây dựng</h1>
      <p>Tosch đang hoàn thiện khu vực theo dõi chi tiết các đợt thanh toán. Chính sách áp dụng được ghi ở phía trên.</p>
    </div>
  </section>;
}
