import React from 'react';

/**
 * Someone who picked a plan and has no account goes sign in -> sign up. The sign-up page of EverShop always ends on the
 * home page, so the place to return to travels in the links, and in a short cookie that the home page reads once.
 */
export function KeepNext({ save }) {
  React.useEffect(() => {
    const next = new URLSearchParams(window.location.search).get('redirect');
    if (!next || !next.startsWith('/') || next.startsWith('//')) return;
    const query = `?redirect=${encodeURIComponent(next)}`;
    document.querySelectorAll('a[href$="/account/login"], a[href$="/account/register"]').forEach(link => {
      if (link.closest('main')) link.setAttribute('href', link.getAttribute('href') + query);
    });
    if (save) document.cookie = `vn_next=${encodeURIComponent(next)}; path=/; max-age=900; samesite=lax`;
  }, []);
  return null;
}
