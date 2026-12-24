/** Sample content of the /cloud demo page. Change names, prices and contacts here, then run sample-cloud.mjs again so the cart uses the same prices. */
export const brand = { name: 'Trạm Mây', phone: '1900 0000', email: 'hotro@trammay.example' };
/** Sample monthly price per unit, in VND before VAT. */
export const unit = { cpu: 45000, ram: 35000, ssd: 1200 };
export const YEAR_OFF = 0.15;
export const steps = {
  cpu: [1, 2, 3, 4, 6, 8, 12, 16],
  ram: [1, 2, 4, 6, 8, 16, 24, 32],
  ssd: [20, 40, 60, 80, 120, 160, 240, 320]
};
export const presets = [
  { name: 'Web giới thiệu', about: 'WordPress, vài trăm lượt xem mỗi ngày', cpu: 1, ram: 2, ssd: 40 },
  { name: 'Shop online', about: 'WooCommerce, vài nghìn sản phẩm', cpu: 2, ram: 4, ssd: 80 },
  { name: 'Phần mềm kế toán', about: 'Nhiều người dùng cùng lúc', cpu: 4, ram: 8, ssd: 160 },
  { name: 'Ứng dụng và dữ liệu lớn', about: 'API, PostgreSQL, hàng đợi', cpu: 8, ram: 16, ssd: 320 }
];
export const products = [
  {
    id: 'server',
    name: 'Cloud Server',
    lead: 'Máy chủ riêng, toàn quyền quản trị. Hợp với ứng dụng tự viết, phần mềm kế toán và shop đang lớn.',
    cols: ['CPU', 'RAM', 'Ổ SSD'],
    plans: [
      ['Trạm 1', 1, 2, 40],
      ['Trạm 2', 2, 4, 80],
      ['Trạm 4', 4, 8, 160],
      ['Trạm 8', 8, 16, 320]
    ].map(([name, cpu, ram, ssd]) => ({
      name,
      spec: [`${cpu} nhân`, `${ram} GB`, `${ssd} GB`],
      price: cpu * unit.cpu + ram * unit.ram + ssd * unit.ssd
    }))
  },
  {
    id: 'hosting',
    name: 'Cloud Hosting',
    lead: 'Tải web lên là chạy, không cần quản trị máy chủ. Hợp với blog, web công ty và landing page.',
    cols: ['Dung lượng', 'Website', 'Hộp thư'],
    plans: [
      { name: 'Hosting S', spec: ['3 GB', '1', '5'], price: 45000 },
      { name: 'Hosting M', spec: ['10 GB', '3', '15'], price: 95000 },
      { name: 'Hosting L', spec: ['25 GB', '10', '50'], price: 189000 },
      { name: 'Hosting XL', spec: ['60 GB', '30', '150'], price: 359000 }
    ]
  },
  {
    id: 'email',
    name: 'Email doanh nghiệp',
    lead: 'Địa chỉ dạng ten@congty.vn cho cả nhóm, dùng trên web, điện thoại và Outlook.',
    cols: ['Hộp thư', 'Mỗi hộp', 'Gửi mỗi giờ'],
    plans: [
      { name: 'Email 5', spec: ['5', '5 GB', '200'], price: 59000 },
      { name: 'Email 20', spec: ['20', '10 GB', '500'], price: 199000 },
      { name: 'Email 50', spec: ['50', '15 GB', '1.000'], price: 449000 },
      { name: 'Email 100', spec: ['100', '20 GB', '2.000'], price: 799000 }
    ]
  }
];
export const domains = [
  ['.vn', 450000],
  ['.com.vn', 350000],
  ['.com', 290000],
  ['.net', 390000],
  ['.shop', 59000],
  ['.cloud', 99000]
];
export const faq = [
  [
    'Tôi nên chọn cloud server hay cloud hosting?',
    'Nếu bạn chỉ cần một website chạy WordPress hoặc HTML, hãy chọn hosting: rẻ hơn và không phải cài đặt gì. Chọn cloud server khi cần cài phần mềm riêng, chạy ứng dụng tự viết hoặc cần tài nguyên không dùng chung.'
  ],
  [
    'Chọn thiếu cấu hình thì sao?',
    'Bạn nâng CPU, RAM hoặc ổ đĩa sau, không phải chuyển dữ liệu sang máy mới. Hãy bắt đầu từ mức vừa đủ rồi tăng khi website đông khách.'
  ],
  ['Cài được hệ điều hành nào?', 'Ubuntu, Debian, AlmaLinux và Windows Server. Riêng Windows cần thêm phí bản quyền.'],
  [
    'Tôi đang dùng nhà cung cấp khác, chuyển sang có khó không?',
    'Bạn gửi thông tin truy cập máy cũ, chúng tôi sao chép dữ liệu và chạy thử trên máy mới. Bạn kiểm tra xong mới trỏ tên miền, nên website cũ vẫn hoạt động trong lúc chuyển.'
  ],
  ['Giá đã gồm VAT chưa?', 'Chưa. Giá trên trang là giá trước thuế. VAT được ghi riêng trên hóa đơn điện tử.'],
  ['Thanh toán bằng cách nào?', 'Chuyển khoản hoặc quét mã QR ngân hàng, theo tháng hoặc theo năm.']
];
export const systems = [
  'Ubuntu 24.04',
  'Ubuntu 22.04',
  'Debian 12',
  'AlmaLinux 9',
  'Windows Server (báo thêm phí bản quyền)'
];

/** What the shop charges at once for one period. */
export const due = (price, year) => (year ? Math.round(price * 12 * (1 - YEAR_OFF)) : price);
const slug = text =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase();
export const sku = (name, year) => `CLOUD-${slug(name)}-${year ? '12T' : '1T'}`;
export const domainSku = end => `CLOUD-TEN-MIEN-${slug(end)}`;
/** Free sizes are sold as parts, so any mix has the right total. An SSD part is 20 GB. */
export const SSD_PART = 20;
export const parts = {
  cpu: ['CPU', '1 nhân CPU', unit.cpu],
  ram: ['RAM', '1 GB RAM', unit.ram],
  ssd: ['SSD', `${SSD_PART} GB ổ SSD`, unit.ssd * SSD_PART]
};
export const describe = (product, plan) =>
  plan.spec
    .map((value, i) =>
      /[a-zA-Z]/.test(value) && product.id === 'server' ? `${value} ${product.cols[i]}` : `${product.cols[i]}: ${value}`
    )
    .join(', ');
/** Every item the shop needs for this page. */
export const catalog = () => [
  ...[false, true].flatMap(year => {
    const term = year ? '12 tháng' : '1 tháng';
    return [
      ...Object.values(parts).map(([code, name, price]) => ({
        sku: sku(code, year),
        name: `Cloud Server tự chọn: ${name}, ${term}`,
        price: due(price, year)
      })),
      ...products.flatMap(p =>
        p.plans.map(plan => ({
          sku: sku(plan.name, year),
          name: `${p.id === 'server' ? 'Cloud Server ' : ''}${plan.name}, ${term} (${describe(p, plan)})`,
          price: due(plan.price, year)
        }))
      )
    ];
  }),
  ...domains.map(([end, price]) => ({ sku: domainSku(end), name: `Tên miền ${end}, 1 năm`, price }))
];
