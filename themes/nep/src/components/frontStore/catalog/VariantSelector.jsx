import { useAppDispatch, useAppState } from '@components/common/context/app.js';
import { useProduct } from '@components/frontStore/catalog/ProductContext.js';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React, { useState } from 'react';
import { useFormContext } from 'react-hook-form';

// Colours the picker can draw. A name that is not here shows as text, so any colour works.
const COLOURS = {
  trắng: '#f4f4f1',
  đen: '#24262a',
  'xanh lá': '#1c5a3e',
  be: '#d3c1a1',
  xám: '#9aa0a3',
  vàng: '#f3b61f',
  'xanh dương': '#2f62b5',
  nâu: '#6d4a35',
  'xanh rêu': '#5f6a3f',
  đỏ: '#c5321f'
};
const COLOUR_CODE = 'mau_sac';
const SIZE_CODE = 'co_ao';

/** Sample size chart: weight decides, height moves it by one step, taste by one more. Replace with your own measurements. */
const CHART = [
  ['S', 55, 162],
  ['M', 62, 167],
  ['L', 70, 172],
  ['XL', 78, 178],
  ['2XL', 88, 190]
];
export function suggestSize(height, weight, taste) {
  if (!(height >= 140 && height <= 205 && weight >= 38 && weight <= 130)) return null;
  let i = CHART.findIndex(([, kg]) => weight <= kg);
  if (i < 0) return 'big';
  if (height > CHART[i][2] + 3) i += 1;
  i = Math.min(Math.max(i + (taste === 'loose' ? 1 : taste === 'tight' ? -1 : 0), 0), CHART.length - 1);
  return CHART[i][0];
}

function FitHelper({ options, pick }) {
  const [v, setV] = useState({ height: '', weight: '', taste: 'normal' });
  const size = suggestSize(Number(v.height), Number(v.weight), v.taste);
  const option = options.find(o => o.optionText === size);
  const number = (key, label, unit) => (
    <label>
      {label} ({unit})
      <input
        type="number"
        inputMode="numeric"
        value={v[key]}
        onChange={e => setV({ ...v, [key]: e.target.value })}
        onKeyDown={e => {
          if (e.key === 'Enter') e.preventDefault();
        }}
      />
    </label>
  );
  return (
    <details className="nep-fit">
      <summary>Chưa biết size? Nhập chiều cao, cân nặng</summary>
      <div className="nep-fit__body">
        <div className="nep-fit__row">
          {number('height', 'Chiều cao', 'cm')}
          {number('weight', 'Cân nặng', 'kg')}
        </div>
        <fieldset>
          <legend className="sr-only">Bạn thích mặc thế nào?</legend>
          {[
            ['tight', 'Ôm'],
            ['normal', 'Vừa'],
            ['loose', 'Rộng']
          ].map(([id, label]) => (
            <label key={id}>
              <input type="radio" checked={v.taste === id} onChange={() => setV({ ...v, taste: id })} />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="nep-fit__out" role="status">
          {size === 'big' ? (
            <>
              Bảng size của mẫu này chưa tới cỡ của bạn.{' '}
              <a className="underline" href="/yeu-cau">
                Hỏi cửa hàng
              </a>
            </>
          ) : size ? (
            <>
              Gợi ý: <strong>size {size}</strong>.
              {option ? (
                <button type="button" onClick={() => pick(option.optionId)}>
                  Chọn size {size}
                </button>
              ) : (
                ' Màu này đang hết size đó.'
              )}
            </>
          ) : v.height && v.weight ? (
            'Kiểm tra lại chiều cao và cân nặng.'
          ) : (
            <a className="underline" href="/chon-size">
              Xem cả bảng size
            </a>
          )}
        </p>
      </div>
    </details>
  );
}

// Options in the address (?mau_sac=1&co_ao=2) are what the shopper chose. The colour on screen counts
// as chosen too; the size never does, so nobody buys a size they did not pick.
function chosenOptions(attributes, url, product) {
  const params = new URLSearchParams(url.split('?')[1] ?? '');
  const chosen = {};
  for (const { attributeCode: code, options } of attributes) {
    const shown = product.attributes?.find(a => a.attributeCode === code)?.optionText;
    const option =
      options.find(o => o.optionId === Number(params.get(code))) ??
      (code === COLOUR_CODE ? options.find(o => o.optionText === shown) : undefined);
    if (option) chosen[code] = option.optionId;
  }
  return chosen;
}

export function VariantSelector() {
  const product = useProduct();
  const { config } = useAppState();
  const dispatch = useAppDispatch();
  const {
    register,
    formState: { errors },
    clearErrors
  } = useFormContext();
  const [busy, setBusy] = useState(false);
  const group = product.variantGroup;
  const attributes = group?.variantAttributes ?? [];
  const chosen = chosenOptions(attributes, config.pageMeta.route.url, product);
  const complete = attributes.every(a => chosen[a.attributeCode]);
  const field = register('variant_selected', { validate: () => complete || _('Please select variant options') });
  if (!attributes.length) return null;

  const exists = (code, id) => {
    const wanted = Object.entries({ ...chosen, [code]: id });
    return group.items.some(item =>
      wanted.every(([c, o]) => item.attributes.some(a => a.attributeCode === c && a.optionId === o))
    );
  };
  const choose = async (code, id) => {
    const url = new URL(window.location.href);
    for (const [c, o] of Object.entries({ ...chosen, [code]: id })) url.searchParams.set(c, o);
    const page = url.toString();
    url.searchParams.set('ajax', 'true');
    setBusy(true);
    try {
      await dispatch.fetchPageData(url);
      window.history.replaceState(null, '', page);
      clearErrors('variant_selected');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="variant variant__container" aria-busy={busy}>
      {attributes.map(({ attributeCode: code, attributeName, options }) => {
        const unique = options.filter((o, i) => options.findIndex(x => x.optionId === o.optionId) === i && o.productId);
        const colour = code === COLOUR_CODE;
        const current = unique.find(o => o.optionId === chosen[code]);
        return (
          <React.Fragment key={code}>
            <fieldset className="nep-pick">
              <legend>
                {attributeName}
                {current && <span>: {current.optionText}</span>}
              </legend>
              <div className={colour ? 'nep-colours' : 'nep-sizes'}>
                {unique.map(o => {
                  const paint = colour && COLOURS[o.optionText.trim().toLowerCase()];
                  return (
                    <button
                      key={o.optionId}
                      type="button"
                      title={o.optionText}
                      aria-label={paint ? o.optionText : undefined}
                      aria-pressed={chosen[code] === o.optionId}
                      disabled={!exists(code, o.optionId)}
                      style={colour && !paint ? { width: 'auto' } : undefined}
                      onClick={() => choose(code, o.optionId)}
                    >
                      {paint ? <span style={{ background: paint }} /> : o.optionText}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {code === SIZE_CODE && <FitHelper options={unique} pick={id => choose(code, id)} />}
          </React.Fragment>
        );
      })}
      <input type="hidden" {...field} />
      {errors.variant_selected && (
        <p role="alert" className="nep-error">
          Chọn size trước khi thêm vào giỏ.
        </p>
      )}
    </div>
  );
}
