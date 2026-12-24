/** The working day, the sums and the warnings. Used by the screen, the home page and the server, so they always agree. */
export const SHIFTS = [
  { id: 's', name: 'Sáng', from: 6, to: 11 },
  { id: 't', name: 'Trưa', from: 11, to: 16 },
  { id: 'c', name: 'Tối', from: 16, to: 22 }
];
export const DAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
export const cell = (day, shift) => `${day}-${shift}`;
export const vnd = n => `${Math.round(n).toLocaleString('vi-VN')} ₫`;
const works = (cells, day, shift, id) => Boolean(cells[cell(day, shift)]?.includes(id));

export function hoursOf(cells, id) {
  let n = 0;
  DAYS.forEach((_, d) =>
    SHIFTS.forEach(s => {
      if (works(cells, d, s.id, id)) n += s.to - s.from;
    })
  );
  return n;
}
export const sheet = (staff, cells) =>
  staff.map(p => {
    const hours = hoursOf(cells, p.id);
    return { ...p, hours, pay: hours * p.wage };
  });
export function warnings(staff, cells) {
  const out = [];
  for (const p of staff) {
    DAYS.forEach((day, d) => {
      if (SHIFTS.every(s => works(cells, d, s.id, p.id))) out.push(`${p.name} làm cả ba ca ${day.toLowerCase()}`);
      if (d < 6 && works(cells, d, 'c', p.id) && works(cells, d + 1, 's', p.id))
        out.push(`${p.name} làm tối ${day.toLowerCase()} rồi mở ca sáng hôm sau, chỉ nghỉ 8 giờ`);
    });
    const hours = hoursOf(cells, p.id);
    if (hours > 48) out.push(`${p.name} làm ${hours} giờ, quá 48 giờ một tuần`);
  }
  DAYS.forEach((day, d) =>
    SHIFTS.forEach(s => {
      if (!cells[cell(d, s.id)]?.length) out.push(`Ca ${s.name.toLowerCase()} ${day.toLowerCase()} chưa có ai`);
    })
  );
  return out;
}
/** Monday of the week that `date` is in, as YYYY-MM-DD on the Vietnamese calendar. */
export function monday(date = new Date(), move = 0) {
  const d = new Date(+date + 7 * 36e5);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + move * 7);
  return d.toISOString().slice(0, 10);
}
export const dayOf = (week, d) => {
  const x = new Date(`${week}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return `${x.getUTCDate()}/${x.getUTCMonth() + 1}`;
};
