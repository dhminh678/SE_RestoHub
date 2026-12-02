import { useState } from 'react';
import { currency, dateTime, request, useData } from './api';
import type { DiscountType, Voucher } from './types';
import { Feedback, Field, formValues, Grid, Panel, useAction, type ScreenProps } from './ui';

function voucherStatus(voucher: Voucher) {
  if (!voucher.is_active) return 'Ngừng áp dụng';
  const now = Date.now();
  const from = Date.parse(voucher.valid_from);
  const until = Date.parse(voucher.valid_until);
  if (now < from) return 'Chưa hiệu lực';
  if (now >= until) return 'Hết hạn';
  return 'Đang hiệu lực';
}

function formatDiscountValue(voucher: Voucher) {
  if (voucher.discount_type === 'PERCENT') return `${voucher.discount_value}%`;
  const integerPart = voucher.discount_value.split('.')[0] ?? '0';
  return currency(integerPart);
}

export function Vouchers({ refresh, reload }: ScreenProps) {
  const list = useData<Voucher[]>('/vouchers', refresh);
  const action = useAction(reload);
  const [discountType, setDiscountType] = useState<DiscountType>('FIXED');

  return (
    <Panel title="Mã giảm giá">
      <Feedback error={list?.error ?? action.error} message={action.message} />
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const b = formValues(form);
          const validFrom = new Date(b.valid_from);
          const validUntil = new Date(b.valid_until);
          void action.run(async () => {
            if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validUntil.getTime())) {
              throw new Error('Thời hạn áp dụng chưa hợp lệ');
            }
            if (validUntil <= validFrom) {
              throw new Error('Thời điểm hết hạn phải sau thời điểm bắt đầu');
            }
            await request('/vouchers', {
              code: b.code.trim().toUpperCase(),
              discount_type: discountType,
              discount_value: b.discount_value.trim(),
              min_subtotal: b.min_subtotal.trim() || '0',
              valid_from: validFrom.toISOString(),
              valid_until: validUntil.toISOString(),
            });
            form.reset();
            setDiscountType('FIXED');
          }, 'Đã tạo mã giảm giá');
        }}
      >
        <Field label="Mã giảm giá">
          <input name="code" maxLength={32} placeholder="VD: SALE10" required />
        </Field>
        <Field label="Loại giảm">
          <select
            name="discount_type"
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as DiscountType)}
          >
            <option value="FIXED">Theo số tiền (VNĐ)</option>
            <option value="PERCENT">Theo phần trăm (%)</option>
          </select>
        </Field>
        <Field label={discountType === 'PERCENT' ? 'Giá trị (%)' : 'Giá trị (VNĐ)'}>
          <input
            name="discount_value"
            type="number"
            min="1"
            step={discountType === 'PERCENT' ? '0.01' : '1'}
            max={discountType === 'PERCENT' ? '100' : undefined}
            required
          />
        </Field>
        <Field label="Mức tiền hàng tối thiểu (VNĐ)">
          <input name="min_subtotal" type="number" min="0" step="1" defaultValue="0" required />
        </Field>
        <Field label="Hiệu lực từ">
          <input name="valid_from" type="datetime-local" required />
        </Field>
        <Field label="Hết hạn lúc">
          <input name="valid_until" type="datetime-local" required />
        </Field>
        <button disabled={action.busy}>Tạo mã giảm giá</button>
      </form>
      {!list && <p className="muted">Đang tải danh sách mã giảm giá...</p>}
      {list?.value && list.value.length === 0 && <p className="muted">Chưa có mã giảm giá nào.</p>}
      {list?.value && list.value.length > 0 && (
        <Grid
          columns={['Mã', 'Loại giảm', 'Giá trị', 'Tối thiểu', 'Hiệu lực từ', 'Hết hạn', 'Trạng thái']}
          rows={list.value.map((voucher) => [
            voucher.code,
            voucher.discount_type === 'PERCENT' ? 'Phần trăm' : 'Số tiền',
            formatDiscountValue(voucher),
            currency(voucher.min_subtotal),
            dateTime(voucher.valid_from),
            dateTime(voucher.valid_until),
            voucherStatus(voucher),
          ])}
        />
      )}
    </Panel>
  );
}
