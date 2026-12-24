import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/** Policy text: "## " headings, "- " lists, paragraphs, and links. Nothing in it can become HTML. */
const linked = text =>
  text.split(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/).map((s, i) =>
    i % 2 ? (
      <a key={i} className="break-all underline" href={s}>
        {s}
      </a>
    ) : (
      s
    )
  );
export function PolicyText({ body }) {
  const blocks = [];
  for (const line of body.split('\n').map(l => l.trim())) {
    const last = blocks.at(-1);
    if (!line) blocks.push(null);
    else if (line.startsWith('## ')) blocks.push({ h: line.slice(3) });
    else if (line.startsWith('- ')) {
      if (last?.li) last.li.push(line.slice(2));
      else blocks.push({ li: [line.slice(2)] });
    } else if (last?.p) last.p.push(line);
    else blocks.push({ p: [line] });
  }
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map(
        (b, i) =>
          b &&
          (b.h ? (
            <h2 key={i} className="pt-4 text-lg font-semibold">
              {b.h}
            </h2>
          ) : b.li ? (
            <ul key={i} className="list-disc space-y-1.5 pl-5">
              {b.li.map((l, j) => (
                <li key={j}>{linked(l)}</li>
              ))}
            </ul>
          ) : (
            <p key={i}>
              {b.p.map((l, j) => (
                <React.Fragment key={j}>
                  {j > 0 && <br />}
                  {linked(l)}
                </React.Fragment>
              ))}
            </p>
          ))
      )}
    </div>
  );
}
const Doc = ({ slug, children }) => (
  <a className="underline underline-offset-2" href={`/chinh-sach/${slug}`} target="_blank" rel="noreferrer">
    {children}
  </a>
);
export const AgreeText = () => (
  <>
    {_('I agree to the')} <Doc slug="dieu-khoan">{_('Terms of sale')}</Doc> {_('and have read the')}{' '}
    <Doc slug="bao-mat">{_('Privacy policy')}</Doc>
  </>
);
export const AdsText = () => <>{_('Send me offers by email. I can stop at any time.')}</>;
export const Tick = React.forwardRef(({ children, error, id, ...props }, ref) => (
  <div className="py-1.5">
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className="mt-0.5 h-4.5 w-4.5 shrink-0 accent-current"
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      <span>{children}</span>
    </label>
    {error && (
      <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-destructive">
        {error}
      </p>
    )}
  </div>
));
/** Save a file made by the server. */
export function saveFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
