import React from 'react';

/** Under the buy button. Each line is something this store really does; edit it with your own terms. */
export default function Promise() {
  return (
    <ul className="nep-promise">
      <li>Trả tiền khi nhận, chuyển khoản hoặc thanh toán online</li>
      <li>Theo dõi đơn từng chặng, từ kho tới tay bạn</li>
      <li>
        <a className="underline" href="/doi-tra">
          Cách đổi size và trả hàng
        </a>
      </li>
    </ul>
  );
}
export const layout = { areaId: 'productSinglePageForm', sortOrder: 60 };
