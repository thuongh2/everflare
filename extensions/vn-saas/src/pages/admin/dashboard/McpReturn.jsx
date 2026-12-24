import React from 'react';

/** After signing in, EverShop always opens the dashboard. Somebody who came to connect an AI app goes back to that. */
export default function McpReturn() {
  React.useEffect(() => {
    const uid = /(?:^|; )vn_mcp_return=([\w-]{10,60})/.exec(document.cookie)?.[1];
    if (!uid) return;
    document.cookie = 'vn_mcp_return=; path=/admin; max-age=0';
    window.location.replace(`/admin/mcp/connect/${uid}`);
  }, []);
  return null;
}
export const layout = { areaId: 'content', sortOrder: 1 };
