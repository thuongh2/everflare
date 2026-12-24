import React from 'react';

// The store name (Admin > Settings > Store) set as large as the footer allows.
export default function FooterWordmark({ setting }) {
  const name = setting?.storeName;
  if (!name) return null;
  return (
    <div className="page-width">
      <a href="/" className="sai-wordmark" style={{ '--letters': Math.max(name.length, 4) }}>
        {name}
      </a>
    </div>
  );
}

export const layout = { areaId: 'footerTop', sortOrder: 10 };
export const query = `query Query { setting { storeName } }`;
