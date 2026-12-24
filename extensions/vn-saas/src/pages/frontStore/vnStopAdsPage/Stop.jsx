import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api } from '../../../ui/kit.js';

/** Opening the page changes nothing, because mail scanners open every link. */
export default function Stop() {
  const [done, setDone] = React.useState(false);
  return (
    <div className="mx-auto max-w-lg space-y-5 px-4 py-16">
      <h1 className="text-3xl font-semibold">{_('Stop advertising emails')}</h1>
      {done ? (
        <p role="status">
          {_('Done. We send no more advertising to this address. Emails about your orders still arrive.')}
        </p>
      ) : (
        <>
          <p>{_('You will get no more advertising for any product of this store.')}</p>
          <Action
            variant="default"
            run={async () => {
              await api('POST', `/privacy/ads/${window.location.pathname.split('/').at(-1)}/stop`);
              setDone(true);
            }}
          >
            {_('Stop advertising')}
          </Action>
        </>
      )}
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
