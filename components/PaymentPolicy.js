export default function PaymentPolicy() {
  return <aside className="payment-policy" aria-labelledby="payment-policy-title">
    <div className="policy-icon" aria-hidden="true">₫</div>
    <div className="policy-copy">
      <h2 id="payment-policy-title">Chính sách thanh toán &amp; Thuế TNCN</h2>
      <p>Hoa hồng của các mã đối soát đã hoàn thành sẽ được chi trả định kỳ vào <strong>Thứ 5 của tuần tiếp theo</strong>, áp dụng quy định thuế hiện hành cho từng đợt chi trả như sau:</p>
      <ul>
        <li><strong>Dưới 5.000.000 VNĐ/lần:</strong> Thanh toán 100% giá trị Tổng doanh thu hợp lệ (không khấu trừ tại nguồn).</li>
        <li><strong>Từ 5.000.000 VNĐ/lần trở lên:</strong> Công ty có trách nhiệm khấu trừ <strong>10% thuế TNCN</strong> trên Tổng doanh thu hợp lệ trước khi chuyển khoản và cung cấp chứng từ khấu trừ thuế theo quy định của Nhà nước.</li>
      </ul>
    </div>
  </aside>;
}
