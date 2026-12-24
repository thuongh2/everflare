import React from 'react';
import { Mark, Wordmark } from '../../../ui/brand.js';

/** Replaces EverShop's logo at the top of the admin (same name). */
export default function Logo({ dashboardUrl }) {
  return (
    <div className="logo flex items-center">
      <a href={dashboardUrl}>
        <Wordmark className="logo__name" />
        <Mark className="logo__mark" />
      </a>
    </div>
  );
}

export const layout = { areaId: 'header', sortOrder: 10 };
export const query = `query Query { dashboardUrl: url(routeId: "dashboard") }`;
