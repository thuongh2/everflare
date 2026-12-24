const act = (action, input, name) => ({ type: 'do', action, ...(name ? { name } : {}), input });
const when = (rules, yes, no = [], match = 'all') => ({ type: 'if', match, rules, yes, no });
const wait = (amount, unit) => ({ type: 'wait', amount, unit });
const unpaid = { field: 'order.payment', op: 'eq', value: 'waiting' };

/** Ready-made workflows. They open in the editor, switched off, so staff read them before using them. */
export const TEMPLATES = [
  {
    key: 'big_order',
    name: 'Báo ngay khi có đơn lớn',
    note: 'Đơn từ 2.000.000 ₫: nhắn nhân viên.',
    definition: {
      trigger: 'order_new',
      steps: [
        when(
          [{ field: 'order.total', op: 'gte', value: 2000000 }],
          [
            act('notify', {
              channel: 'all',
              text: 'Đơn lớn #{{ order.number }}: {{ order.total | money }}\nKhách: {{ customer.name }}, đã đặt {{ customer.orders }} đơn\n{{ order.items }}\n{{ order.admin_url }}'
            })
          ]
        )
      ]
    }
  },
  {
    key: 'transfer',
    name: 'Nhắc chuyển khoản, quá hạn thì hủy',
    note: 'Sau 24 giờ nhắc khách qua email, thêm 24 giờ nữa chưa trả thì hủy đơn.',
    definition: {
      trigger: 'order_new',
      steps: [
        when(
          [{ field: 'order.method_code', op: 'eq', value: 'bank_transfer' }],
          [
            wait(24, 'hour'),
            when(
              [unpaid],
              [
                act('email', {
                  to: 'customer',
                  subject: 'Đơn #{{ order.number }} đang chờ thanh toán',
                  text: 'Chào {{ customer.name }},\n\nĐơn #{{ order.number }} ({{ order.total | money }}) vẫn đang chờ chuyển khoản. Thông tin chuyển khoản ở đây:\n{{ order.pay_url }}\n\nNếu bạn đã chuyển, xin bỏ qua thư này. Sau 24 giờ nữa đơn sẽ tự hủy.',
                  marketing: false
                }),
                wait(24, 'hour'),
                when([unpaid], [act('cancel_order', { reason: 'Quá 48 giờ chưa nhận được chuyển khoản' })])
              ]
            )
          ]
        )
      ]
    }
  },
  {
    key: 'auto_confirm',
    name: 'Đơn đã trả tiền: tự xác nhận',
    note: 'Khách trả tiền trước thì đơn vào thẳng bước lấy hàng.',
    definition: {
      trigger: 'order_paid',
      steps: [when([{ field: 'order.step', op: 'eq', value: 'confirm' }], [act('confirm_order', {})])]
    }
  },
  {
    key: 'confirmed_mail',
    name: 'Báo khách khi đơn được xác nhận',
    note: 'Email kèm link theo dõi đơn.',
    definition: {
      trigger: 'order_confirmed',
      steps: [
        act('email', {
          to: 'customer',
          subject: 'Đơn #{{ order.number }} đã được xác nhận',
          text: 'Chào {{ customer.name }},\n\nCửa hàng đã xác nhận đơn #{{ order.number }} và đang chuẩn bị hàng:\n{{ order.items }}\n\nTheo dõi đơn tại:\n{{ order.track_url }}',
          marketing: false
        })
      ]
    }
  },
  {
    key: 'out_mail',
    name: 'Báo khách khi bưu tá đang giao',
    note: 'Nhắc giữ điện thoại, kèm số tiền cần trả nếu là COD.',
    definition: {
      trigger: 'order_out',
      steps: [
        act('email', {
          to: 'customer',
          subject: 'Bưu tá đang giao đơn #{{ order.number }}, bạn để ý điện thoại nhé',
          text: 'Chào {{ customer.name }},\n\nBưu tá đang giao đơn #{{ order.number }}. Bạn giữ điện thoại giúp nhé.\n{% if order.payment == "waiting" %}Số tiền cần trả khi nhận: {{ order.total | money }}{% else %}Đơn đã thanh toán, bạn không cần trả thêm.{% endif %}\n\n{{ order.track_url }}',
          marketing: false
        })
      ]
    }
  },
  {
    key: 'failed',
    name: 'Giao không thành công: báo cả hai bên',
    note: 'Nhắn nhân viên gọi khách và email xin lịch giao lại.',
    definition: {
      trigger: 'delivery_failed',
      steps: [
        act('notify', {
          channel: 'all',
          text: 'Giao không thành công đơn #{{ order.number }}\nKhách: {{ customer.name }}, {{ customer.phone }}\n{{ order.admin_url }}'
        }),
        act('email', {
          to: 'customer',
          subject: 'Chưa giao được đơn #{{ order.number }}',
          text: 'Chào {{ customer.name }},\n\nBưu tá chưa gặp được bạn để giao đơn #{{ order.number }}. Cửa hàng sẽ gọi để hẹn lại giờ giao.\n\n{{ order.track_url }}',
          marketing: false
        })
      ]
    }
  },
  {
    key: 'thanks',
    name: 'Cảm ơn và tặng mã sau khi giao',
    note: '3 ngày sau khi giao: tạo mã giảm 10% riêng cho khách rồi gửi email.',
    definition: {
      trigger: 'order_delivered',
      steps: [
        wait(3, 'day'),
        when(
          [
            { field: 'customer.email', op: 'filled' },
            { field: 'order.payment', op: 'eq', value: 'paid' }
          ],
          [
            act('coupon', { prefix: 'CAMON', type: 'percent', value: 10, days: 30, uses: 1 }, 'coupon'),
            act('email', {
              to: 'customer',
              subject: 'Cảm ơn bạn đã mua hàng',
              text: 'Chào {{ customer.name }},\n\nCảm ơn bạn đã mua {{ order.items }}. Tặng bạn mã giảm 10% cho đơn sau: {{ steps.coupon.code }}, dùng đến hết {{ steps.coupon.ends }}.\n\n{{ shop.url }}',
              marketing: true
            })
          ]
        )
      ]
    }
  },
  {
    key: 'sold_out',
    name: 'Hết hàng thì ẩn sản phẩm',
    note: 'Còn 0 cái: tắt bán và báo nhân viên. Còn 1 đến 2 cái: chỉ báo.',
    definition: {
      trigger: 'low_stock',
      steps: [
        when(
          [{ field: 'product.stock', op: 'lte', value: 0 }],
          [
            act('product_sale', { state: 'off' }),
            act('notify', {
              channel: 'all',
              text: 'Hết hàng, đã tắt bán: {{ product.name }} ({{ product.sku }})\n{{ product.admin_url }}'
            })
          ],
          [
            act('notify', {
              channel: 'all',
              text: 'Sắp hết: {{ product.name }} ({{ product.sku }}) còn {{ product.stock }}\n{{ product.admin_url }}'
            })
          ]
        )
      ]
    }
  },
  {
    key: 'plan_overdue',
    name: 'Nhắc gói thuê bao quá hạn',
    note: 'Email ngay, 3 ngày sau chưa trả thì nhắc lại và báo nhân viên.',
    definition: {
      trigger: 'plan_overdue',
      steps: [
        act('email', {
          to: 'customer',
          subject: 'Gói {{ plan.name }} đã quá hạn thanh toán',
          text: 'Chào {{ customer.name }},\n\nGói {{ plan.name }} của {{ plan.organization }} đã quá hạn. Bạn thanh toán tại đây để tiếp tục sử dụng:\n{{ plan.url }}',
          marketing: false
        }),
        wait(3, 'day'),
        when(
          [{ field: 'plan.status', op: 'eq', value: 'past_due' }],
          [
            act('email', {
              to: 'customer',
              subject: 'Nhắc lại: gói {{ plan.name }} chưa được thanh toán',
              text: 'Chào {{ customer.name }},\n\nChúng tôi vẫn chưa nhận được thanh toán cho gói {{ plan.name }}. Thanh toán tại:\n{{ plan.url }}',
              marketing: false
            }),
            act('notify', { channel: 'all', text: '{{ plan.organization }} quá hạn gói {{ plan.name }} hơn 3 ngày' })
          ]
        )
      ]
    }
  },
  {
    key: 'daily',
    name: 'Báo cáo doanh số mỗi sáng',
    note: '8 giờ hằng ngày, gửi qua Telegram, Zalo.',
    definition: {
      trigger: 'schedule',
      schedule: { every: 'day', time: '08:00' },
      steps: [
        act('notify', {
          channel: 'all',
          text: 'Hôm qua: {{ report.yesterday_orders }} đơn, {{ report.yesterday_total | money }}\nTháng này: {{ report.month_total | money }}\nChờ giao: {{ report.to_ship }}. Chờ xác nhận chuyển khoản: {{ report.transfers }}. Sắp hết hàng: {{ report.low_stock }}'
        })
      ]
    }
  },
  {
    key: 'webhook',
    name: 'Gửi đơn đã trả tiền sang hệ thống khác',
    note: 'POST JSON có chữ ký tới n8n, Make, kho, kế toán…',
    definition: { trigger: 'order_paid', steps: [act('webhook', { url: 'https://' })] }
  }
];
