import type { ReactNode } from "react";
import type { Namespace } from "./config";

/** Форма словника = форма `messages/uk/*.json` (джерело істини). */
export type Messages = (typeof import("./messages"))["MESSAGES"]["uk"];

type Join<K extends string, P> = P extends string ? (P extends "" ? K : `${K}.${P}`) : never;
type Paths<T, D extends unknown[] = []> = D["length"] extends 4
  ? never
  : T extends string
    ? ""
    : { [K in keyof T & string]: Join<K, Paths<T[K], [...D, 0]>> }[keyof T & string];

export type KeyOf<N extends Namespace> = Paths<Messages[N]>;
/** Повний ключ `namespace.шлях` (для дескрипторів у чистій логіці). */
export type MessageKey = { [N in Namespace]: `${N}.${KeyOf<N>}` }[Namespace];

export type MessageValues = Record<string, string | number | boolean | Date | null | undefined>;
export type RichValues = Record<string, string | number | boolean | Date | null | undefined | ((chunks: ReactNode) => ReactNode)>;

export type Translator<N extends Namespace> = {
  (key: KeyOf<N>, values?: MessageValues): string;
  rich(key: KeyOf<N>, values: RichValues): ReactNode;
  has(key: string): boolean;
};
