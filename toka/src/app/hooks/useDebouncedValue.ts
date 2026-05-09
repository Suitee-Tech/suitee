import { useEffect, useState } from "react";

/**
 * Returns a debounced copy of `value`. The debounced value only updates after
 * `delay` ms have passed without `value` changing. Useful for throttling
 * expensive effects (e.g. global search fan-out) while a user is typing.
 *
 * @example
 * const term = useDebouncedValue(input, 250);
 * useEffect(() => { if (term) fetch(...) }, [term]);
 */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
