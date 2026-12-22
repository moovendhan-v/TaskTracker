'use client';

import { useEffect, useState } from 'react';

/**
 * The year, for the copyright line. The page is exported once at build time, so the build year is
 * rendered first and the visitor's clock takes over after load: the line never goes stale.
 */
export function CurrentYear() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  useEffect(() => setYear(new Date().getFullYear()), []);
  return <>{year}</>;
}
