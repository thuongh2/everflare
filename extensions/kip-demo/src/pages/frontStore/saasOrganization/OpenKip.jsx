import React from 'react';

/** The way from the plan page into the software that was bought. */
export default function OpenKip() {
  return (
    <p className="kip-open">
      <a href="/kip">Mở bảng ca</a> Xếp ca, xem giờ công và lương của đội bạn.
    </p>
  );
}
export const layout = { areaId: 'content', sortOrder: 5 };
