import { SettingMenuItem } from '@evershop/evershop/components/admin/SettingMenuItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/** This extension's pages in EverShop's Settings menu. */
export default function SaasSettingMenu({ legal, einvoice, subscriptions, notify, ai, mcp, api, social, staff }) {
  // On a phone the menu is a row to swipe: bring the open page into view.
  React.useEffect(() => {
    const timer = setTimeout(() => {
      const here = document.querySelector('.setting-page-menu [aria-current="page"]');
      const row = here?.closest('.setting-page-menu');
      if (row) row.scrollLeft = here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2;
    }, 50);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <SettingMenuItem
        url={legal}
        title={_('Legal')}
        description={_('Owner details, terms, privacy and other policies')}
      />
      <SettingMenuItem
        url={einvoice}
        title={_('E-invoices')}
        description={_('Xinvoice keys, invoice series and VAT')}
      />
      <SettingMenuItem
        url={notify}
        title={_('Notifications')}
        description={_('Telegram, Zalo and message statistics')}
      />
      <SettingMenuItem url={ai} title={_('AI assistant')} description={_('Model, key, who can use it and cost')} />
      <SettingMenuItem
        url={subscriptions}
        title={_('Subscriptions and data')}
        description={_('Billing rules and how long data is kept')}
      />
      <SettingMenuItem
        url={mcp}
        title={_('AI connections')}
        description={_('Let Claude, Codex and other AI apps work with the store')}
      />
      <SettingMenuItem
        url={api}
        title={_('API for partners')}
        description={_('Keys for other software, with only the rights you choose')}
      />
      <SettingMenuItem
        url={social}
        title={_('Google and Facebook login')}
        description={_('Let customers sign in without a password')}
      />
      <SettingMenuItem url={staff} title={_('Staff')} description={_('What each admin may change')} />
    </>
  );
}

export const layout = { areaId: 'settingPageMenu', sortOrder: 25 };
export const query = `
  query Query {
    legal: url(routeId: "saasLegal")
    einvoice: url(routeId: "saasXinvoice")
    notify: url(routeId: "saasNotify")
    ai: url(routeId: "saasAi")
    subscriptions: url(routeId: "saasSettings")
    mcp: url(routeId: "saasMcp")
    api: url(routeId: "saasApi")
    social: url(routeId: "saasSocial")
    staff: url(routeId: "saasStaff")
  }
`;
