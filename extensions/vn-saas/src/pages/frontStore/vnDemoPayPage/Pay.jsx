import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, money, Panel } from '../../../ui/kit.js';

/** Stands in for a gateway's page on a practice store. It asks for no card, account or password. */
export default function Pay() {
  const [d, setD] = React.useState(null);
  const [error, setError] = React.useState('');
  const ref = React.useRef('');
  React.useEffect(() => {
    ref.current = window.location.pathname.split('/').filter(Boolean).pop();
    api('GET', `/demo-pay/${ref.current}`).then(setD, e => setError(e.message));
  }, []);
  const answer = paid => async () => {
    const { url } = await api('POST', `/demo-pay/${ref.current}`, { paid });
    window.location.href = url;
    await new Promise(r => {
      setTimeout(r, 5000);
    });
  };
  return (
    <div className="page-width mx-auto max-w-lg py-16">
      <Panel
        title={_('Practice payment gateway')}
        note={_('Only for trying out the store. No real money moves and no card is asked for.')}
      >
        {error && <p role="alert">{error}</p>}
        {d && (
          <>
            <p className="mb-5 text-lg">
              {d.number && `${_('Order')} #${d.number}: `}
              <strong>{money(d.amount)}</strong>
            </p>
            {d.open ? (
              <div className="flex flex-wrap gap-3">
                <Action variant="default" size="lg" run={answer(true)}>
                  {_('Pretend it was paid')}
                </Action>
                <Action size="lg" run={answer(false)}>
                  {_('Pretend it failed')}
                </Action>
              </div>
            ) : (
              <p>{_('This payment has ended.')}</p>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
