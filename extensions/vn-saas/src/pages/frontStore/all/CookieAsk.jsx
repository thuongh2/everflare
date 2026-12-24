import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api } from '../../../ui/kit.js';

const keep = value => {
  document.cookie = `vn_stats=${value}; path=/; max-age=${180 * 86400}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
};

/** Asked only when the store uses Google Analytics. Both answers are one click and look the same; no answer means no. */
export default function CookieAsk({ setting: { gaMeasurementId } }) {
  const [open, setOpen] = React.useState(false);
  const on = /^G-[A-Z0-9]+$/i.test(gaMeasurementId ?? '');
  React.useEffect(() => {
    if (on && !/(?:^|; )vn_stats=/.test(document.cookie)) setOpen(true);
  }, []);
  if (!on || !open) return null;
  const answer = granted => async () => {
    setOpen(false);
    keep(granted ? 'yes' : 'no');
    // Without proof of the answer the statistics stay off.
    try {
      await api('POST', '/privacy/cookies', {
        visitor: crypto.randomUUID?.() ?? '00000000-0000-4000-8000-000000000000',
        granted
      });
      if (granted) window.location.reload();
    } catch {
      if (granted) document.cookie = 'vn_stats=; path=/; max-age=0';
    }
  };
  const button = 'h-11 flex-1 rounded-md border border-foreground px-4 text-sm font-medium hover:bg-muted';
  return (
    <section
      aria-label={_('Usage statistics')}
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-lg border border-border bg-background p-4 text-foreground shadow-lg sm:left-4 sm:mx-0"
    >
      <p className="text-sm">
        {_('May we use Google Analytics to count visits? The shop works the same if you refuse.')}{' '}
        <a className="underline" href="/chinh-sach/bao-mat">
          {_('Privacy policy')}
        </a>
      </p>
      <div className="mt-3 flex gap-3">
        <button type="button" className={button} onClick={answer(false)}>
          {_('Refuse')}
        </button>
        <button type="button" className={button} onClick={answer(true)}>
          {_('Agree')}
        </button>
      </div>
    </section>
  );
}
export const layout = { areaId: 'body', sortOrder: 80 };
export const query = `query Query { setting { gaMeasurementId } }`;
