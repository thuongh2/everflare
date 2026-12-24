import React from 'react';

/**
 * Google Analytics stays off until the visitor agrees. This runs in the page head before EverShop's own Analytics script:
 * `ga-disable-…` is Google's switch that stops every hit and cookie for that id.
 */
export default function AnalyticsGate({ setting: { gaMeasurementId: id } }) {
  if (!/^G-[A-Z0-9]+$/i.test(id ?? '')) return null;
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `if(!/(?:^|; )vn_stats=yes(?:;|$)/.test(document.cookie))window['ga-disable-${id.toUpperCase()}']=true;`
      }}
    />
  );
}
export const layout = { areaId: 'head', sortOrder: 40 };
export const query = `query Query { setting { gaMeasurementId } }`;
