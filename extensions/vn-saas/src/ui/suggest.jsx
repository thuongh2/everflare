import { Autocomplete } from '@base-ui/react/autocomplete';
import React from 'react';
import { box } from './kit.js';

/** A text field that offers what is already known. Anything may still be typed. `options`: [value, extra words]. */
export function Suggest({ value, onChange, options = [], ...props }) {
  const items = React.useMemo(() => options.map(([v, more]) => ({ value: v, more })), [options]);
  const has = (item, query) => `${item.value} ${item.more ?? ''}`.toLowerCase().includes(query.trim().toLowerCase());
  return (
    <Autocomplete.Root
      items={items}
      value={value ?? ''}
      onValueChange={onChange}
      itemToStringValue={i => i.value}
      filter={has}
      limit={50}
      openOnInputClick
    >
      <Autocomplete.Input className={box} {...props} />
      <Autocomplete.Portal>
        <Autocomplete.Positioner align="start" sideOffset={4} className="isolate z-5000">
          <Autocomplete.Popup className="max-h-[min(20rem,var(--available-height))] w-auto min-w-(--anchor-width) max-w-[min(28rem,var(--available-width))] overflow-y-auto rounded-md bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 data-empty:hidden">
            <Autocomplete.List className="p-1">
              {item => (
                <Autocomplete.Item
                  key={item.value}
                  value={item}
                  className="cursor-pointer rounded-sm px-2 py-1.5 text-sm outline-hidden data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {item.value}
                  {item.more && <span className="block text-xs text-muted-foreground">{item.more}</span>}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
