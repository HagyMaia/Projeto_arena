import { useCallback, useRef } from "react";

/** Descarta respostas atrasadas: `const current = begin()` antes da chamada; aplique o resultado só se `current()`. */
export function useLatest() {
  const seq = useRef(0);
  return useCallback(() => {
    const mine = ++seq.current;
    return () => mine === seq.current;
  }, []);
}
