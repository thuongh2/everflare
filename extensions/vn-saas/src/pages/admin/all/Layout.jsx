import Area from '@evershop/evershop/components/common/Area';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/**
 * Every menu click loads a new page, which would put the menu back at its top. This runs while the page is still being read,
 * so the menu is in place before it is seen. The open page is always brought into view.
 */
const KEEP_MENU = `(window.vnKeepMenu = function () {
  var menu = document.getElementById('admin-menu'), key = 'vn-menu-top';
  if (!menu) return;
  try { menu.scrollTop = Number(sessionStorage.getItem(key)) || 0; } catch (e) {}
  var here = location.pathname, best = null, foot = menu.querySelector('.root-nav-item:last-child');
  menu.querySelectorAll('.nav-item > a').forEach(function (a) {
    var path = new URL(a.href, location.href).pathname;
    if ((here === path || here.indexOf(path + '/') === 0) && (!best || path.length > best.path.length)) best = { a: a, path: path };
  });
  if (best && !(foot && foot.contains(best.a))) {
    var box = menu.getBoundingClientRect(), at = best.a.getBoundingClientRect(), bottom = box.bottom - (foot ? foot.offsetHeight : 0);
    if (at.top < box.top) menu.scrollTop -= box.top - at.top + 32; else if (at.bottom > bottom) menu.scrollTop += at.bottom - bottom + 32;
  }
})();
addEventListener('pagehide', function () { try { sessionStorage.setItem('vn-menu-top', String(document.getElementById('admin-menu').scrollTop)); } catch (e) {} });`;

/** Links (written with or without the domain) to pages this person's role does not include. The server refuses those pages too; this only keeps them out of sight. */
function hide(closed) {
  if (!closed?.length) return null;
  // "#" is the media library in the menu, the only entry that is not a page.
  const urls = closed.filter(u => u !== '#').map(u => `[href$=${JSON.stringify(u)}]`),
    media = closed.includes('#') ? '.item-group > li:has(> a[href="#"]),' : '';
  // The logo leads to the dashboard, which sends everybody to the first page they do have, so it stays.
  const css = `${media}${urls.map(u => `a${u}:not(.header a),li:has(> a${u})`).join(',')},.root-nav-item:has(.root-label > a:is(${urls.join(',')})),.root-nav-item:has(.item-group a):not(:has(.item-group a:not(${[...urls, ...(media ? ['[href="#"]'] : [])].join(',')}))){display:none!important}`;
  return <style dangerouslySetInnerHTML={{ __html: css.replaceAll('<', '') }} />;
}

/** Replaces EverShop's admin frame (same name). On small screens the menu slides in; every area keeps its id. */
export default function AdminLayout({ closed }) {
  const [open, setOpen] = React.useState(false);
  const toggle = React.useRef(null);
  const menu = React.useRef(null);
  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  // A few EverShop pages are drawn a second time in the browser, which loses the position set by the script.
  React.useLayoutEffect(() => {
    window.vnKeepMenu?.();
  }, []);
  React.useEffect(() => {
    if (!open) return undefined;
    menu.current?.querySelector('a')?.focus();
    const key = e => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', key);
    document.body.classList.add('admin-menu-open');
    return () => {
      document.removeEventListener('keydown', key);
      document.body.classList.remove('admin-menu-open');
    };
  }, [open]);
  return (
    <>
      {hide(closed)}
      <div className="header">
        <button
          ref={toggle}
          type="button"
          className="admin-menu-button"
          aria-expanded={open}
          aria-controls="admin-menu"
          aria-label={open ? _('Close menu') : _('Open menu')}
          onClick={() => setOpen(o => !o)}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
        <Area id="header" noOuter />
      </div>
      <div className="content-wrapper">
        {open && <div className="admin-menu-scrim" onClick={close} aria-hidden="true" />}
        <div ref={menu} id="admin-menu" className={`admin-navigation ${open ? 'is-open' : ''}`}>
          <Area id="adminNavigation" noOuter />
        </div>
        <script dangerouslySetInnerHTML={{ __html: KEEP_MENU }} />
        <div className="main-content">
          <Area id="content" className="main-content-inner" />
          <div className="footer flex justify-between">
            <Area id="footerLeft" className="footer-left" />
            <Area id="footerRight" className="footer-right" />
          </div>
        </div>
      </div>
    </>
  );
}

export const layout = { areaId: 'body', sortOrder: 10 };
export const query = `query Query { closed: vnClosedPages }`;
