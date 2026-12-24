import {
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem
} from '@evershop/evershop/components/common/ui/DropdownMenu';
import { Menu } from '@base-ui/react/menu';
import React from 'react';

/**
 * A few pages of EverShop itself still hold a plain <select>. Their files are not ours to change, so the list of the
 * browser is stopped from opening and the same options are shown in the menu of the store. Touch screens keep their own picker.
 */
export default function NativeSelects() {
  const [from, setFrom] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const shown = React.useRef(false);
  const closed = React.useRef(0);
  const turn = on => {
    if (shown.current && !on) closed.current = Date.now();
    shown.current = on;
    setOpen(on);
  };
  React.useEffect(() => {
    let touch = false;
    const show = (e, select) => {
      e.preventDefault();
      select.focus();
      setFrom(select);
      turn(!shown.current && Date.now() - closed.current > 250);
    }; // the press that closes the list must not open it again
    const find = e => {
      const s = e.target.closest?.('select');
      return s && !s.disabled && !s.multiple && s.size < 2 ? s : null;
    };
    const point = e => {
      touch = e.pointerType === 'touch';
    };
    const press = e => {
      const s = find(e);
      if (s && !touch && e.button === 0) show(e, s);
    };
    const key = e => {
      const s = find(e);
      if (s && !e.metaKey && !e.ctrlKey && [' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) show(e, s);
    };
    document.addEventListener('pointerdown', point, true);
    document.addEventListener('mousedown', press, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', point, true);
      document.removeEventListener('mousedown', press, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  if (!from) return null;
  const choose = value => {
    // React listens to the browser's own setter, so the value goes in through it.
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(from, value);
    from.dispatchEvent(new Event('change', { bubbles: true }));
    turn(false);
  };
  return (
    <DropdownMenu open={open} onOpenChange={turn} modal={false}>
      <Menu.Portal container={from.closest('dialog, [role="dialog"], [role="alertdialog"]') ?? undefined}>
        <Menu.Positioner anchor={from} align="start" sideOffset={4} className="isolate z-5000 outline-none">
          <Menu.Popup
            finalFocus={{ current: from }}
            aria-label={from.getAttribute('aria-label') ?? from.labels?.[0]?.firstChild?.textContent ?? undefined}
            className="max-h-[min(20rem,var(--available-height))] min-w-(--anchor-width) max-w-[min(28rem,var(--available-width))] overflow-y-auto rounded-md bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
          >
            <DropdownMenuRadioGroup value={from.value} onValueChange={choose}>
              {Array.from(from.options, o => (
                <DropdownMenuRadioItem
                  key={o.value}
                  value={o.value}
                  disabled={o.disabled}
                  closeOnClick
                  className="cursor-pointer data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {o.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </DropdownMenu>
  );
}
