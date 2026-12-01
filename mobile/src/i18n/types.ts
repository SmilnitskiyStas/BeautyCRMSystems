import type { uk } from "./uk";

type Widen<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Widen<U>[]
    : T extends object
      ? { [K in keyof T]: Widen<T[K]> }
      : T;

/** Форма словника: кожна мова мусить мати той самий набір ключів, що й `uk` (перевіряє tsc + тест повноти). */
export type Messages = Widen<typeof uk>;
