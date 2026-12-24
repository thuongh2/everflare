const show = m => (m instanceof Error ? (m.stack ?? m.message) : m);
export const debug = () => {},
  error = m => console.error(show(m)),
  warning = m => console.warn(show(m)),
  info = m => console.log(show(m)),
  success = info;
