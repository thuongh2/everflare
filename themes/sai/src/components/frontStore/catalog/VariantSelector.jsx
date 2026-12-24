import { useAppDispatch, useAppState } from '@components/common/context/app.js';
import { useProduct } from '@components/frontStore/catalog/ProductContext.js';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React, { useState } from 'react';
import { useFormContext } from 'react-hook-form';

// Colour names the picker can draw. A name that is not here shows as text, so any colour works.
const COLOURS = {
  đỏ: '#db2f16',
  đen: '#17171b',
  trắng: '#ffffff',
  xám: '#8d939b',
  'xanh dương': '#1f4fe0',
  'xanh lá': '#1c6b46',
  'xanh rêu': '#5c6b3c',
  vàng: '#f2b21b',
  cam: '#e8681a',
  tím: '#7567d8',
  hồng: '#f08a86',
  nâu: '#7a4a2b',
  be: '#dccbb0',
  bạc: '#c4c8cc',
  'xanh ngọc': '#1a9c96'
};
const COLOUR_CODE = 'mau_sac';
const SIZE_CODE = 'co_giay';

// Options in the address (?mau_sac=1&co_giay=2) are what the shopper chose. The colour on screen counts
// as chosen too; the size never does, so nobody buys a size they did not pick.
function chosenOptions(attributes, url, product) {
  const params = new URLSearchParams(url.split('?')[1] ?? '');
  const chosen = {};
  for (const { attributeCode, options } of attributes) {
    const id = Number(params.get(attributeCode));
    const shown = product.attributes?.find(a => a.attributeCode === attributeCode)?.optionText;
    const option =
      options.find(o => o.optionId === id) ??
      (attributeCode === COLOUR_CODE ? options.find(o => o.optionText === shown) : undefined);
    if (option) chosen[attributeCode] = option.optionId;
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

  const exists = (code, optionId) => {
    const wanted = Object.entries({ ...chosen, [code]: optionId });
    return group.items.some(item =>
      wanted.every(([c, id]) => item.attributes.some(a => a.attributeCode === c && a.optionId === id))
    );
  };
  const choose = async (code, optionId) => {
    const url = new URL(window.location.href);
    for (const [c, id] of Object.entries({ ...chosen, [code]: optionId })) url.searchParams.set(c, id);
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
        return (
          <fieldset key={code} className="sai-options">
            <legend>{attributeName}</legend>
            {code === SIZE_CODE && (
              <a className="sai-options__help" href="/chon-size">
                Cách đo chân
              </a>
            )}
            <ul className={code === SIZE_CODE ? 'sai-options__sizes' : 'sai-options__list'}>
              {unique.map(o => {
                const paint = code === COLOUR_CODE && COLOURS[o.optionText.trim().toLowerCase()];
                return (
                  <li key={o.optionId}>
                    <button
                      type="button"
                      className="sai-option"
                      aria-pressed={chosen[code] === o.optionId}
                      disabled={!exists(code, o.optionId)}
                      onClick={() => choose(code, o.optionId)}
                    >
                      {paint && <span className="sai-option__paint" style={{ background: paint }} aria-hidden="true" />}
                      <span>{o.optionText}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
      <input type="hidden" {...field} />
      {errors.variant_selected && (
        <p role="alert" className="sai-options__error">
          Chọn size trước khi thêm vào giỏ.
        </p>
      )}
    </div>
  );
}
