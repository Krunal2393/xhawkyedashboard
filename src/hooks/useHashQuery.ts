import { useEffect, useState } from 'react';

function read(): string {
  const hash = window.location.hash;
  const mark = hash.indexOf('?');
  return mark < 0 ? '' : hash.slice(mark + 1);
}

/**
 * The part after "?" in the hash, e.g. "username=JVB01" for
 * "#/positions?username=JVB01". Screens use it to open with a filter set.
 */
export function useHashQuery(): string {
  const [query, setQuery] = useState(read);
  useEffect(() => {
    const handle = () => setQuery(read());
    window.addEventListener('hashchange', handle);
    return () => window.removeEventListener('hashchange', handle);
  }, []);
  return query;
}
