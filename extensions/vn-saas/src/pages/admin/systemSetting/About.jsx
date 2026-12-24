import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Wordmark } from '../../../ui/brand.js';
import { Panel } from '../../../ui/kit.js';

const Link = ({ to, children }) => (
  <a className="underline underline-offset-4" href={to} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

/** The notices the GPL asks an interactive program to be able to show: what it is made from, its licence, and no warranty. */
export default function About({ version }) {
  return (
    <Panel title={_('About')}>
      <div className="space-y-3 text-sm">
        <Wordmark style={{ width: '9rem', height: 'auto' }} />
        <p>{_('Everflare is an independent project based on EverShop ${version}, with changes.', { version })}</p>
        <p>{_('Free software under the GNU GPL version 3, without any warranty.')}</p>
        <p className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to="https://github.com/thuongh2/everflare">{_('Source code')}</Link>
          <Link to="https://www.gnu.org/licenses/gpl-3.0.html">{_('Licence')}</Link>
          <Link to="https://evershop.io">EverShop</Link>
        </p>
      </div>
    </Panel>
  );
}
export const layout = { areaId: 'systemSetting', sortOrder: 100 };
export const query = `query Query { version }`;
