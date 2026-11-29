/**
 * Стабільний колір категорії послуги (категорія - вільний текст). Кольори - CSS-змінні `--cat-*` у beauty.css.
 * Ключові слова (укр.+eng, без регістру) -> окремий колір; невідома категорія -> стабільний fallback за хешем назви.
 * Класи записані літерально, щоб Tailwind їх бачив.
 */
import type { ServiceCategoryColor, ServiceCategoryStyle } from "../../types";

export type CategoryKey = ServiceCategoryColor | "fb0" | "fb1" | "fb2" | "fb3" | "none";

/** Палітра для вибору користувачем: ключ + підпис. Порядок = порядок у пікері. */
export const CATEGORY_PALETTE: { key: ServiceCategoryColor; label: string }[] = [
  { key: "hair", label: "Зелений" },
  { key: "nails", label: "Фіолетовий" },
  { key: "face", label: "Теракотовий" },
  { key: "brows", label: "Гірчичний" },
  { key: "spa", label: "Бірюзовий" },
  { key: "blue", label: "Синій" },
  { key: "rose", label: "Рожевий" },
  { key: "olive", label: "Оливковий" },
  { key: "slate", label: "Сірий" },
];

const BG: Record<CategoryKey, string> = {
  blue: "bg-(--cat-blue)",
  rose: "bg-(--cat-rose)",
  olive: "bg-(--cat-olive)",
  slate: "bg-(--cat-slate)",
  hair: "bg-(--cat-hair)",
  nails: "bg-(--cat-nails)",
  face: "bg-(--cat-face)",
  brows: "bg-(--cat-brows)",
  spa: "bg-(--cat-spa)",
  fb0: "bg-(--cat-fb0)",
  fb1: "bg-(--cat-fb1)",
  fb2: "bg-(--cat-fb2)",
  fb3: "bg-(--cat-fb3)",
  none: "bg-(--outline-variant)",
};

/** Порядок важливий: «шкіра голови» -> волосся раніше за «шкір» -> обличчя. */
const RULES: [CategoryKey, RegExp][] = [
  ["hair", /волосс|стрижк|фарбув|укладк|барбер|hair|barber/],
  ["nails", /нігт|манікюр|педикюр|nail|manicure|pedicure/],
  ["brows", /брів|брови|вій|вії|brow|lash/],
  ["spa", /масаж|(^|[^\p{L}])спа([^\p{L}]|$)|spa|wellness/u],
  ["face", /обличч|шкір|косметолог|face|skin|facial/],
];
const FALLBACKS: CategoryKey[] = ["fb0", "fb1", "fb2", "fb3"];

export function categoryKey(category: string | null | undefined): CategoryKey {
  const name = category?.trim().toLowerCase();
  if (!name) return "none";
  const hit = RULES.find(([, re]) => re.test(name));
  if (hit) return hit[0];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return FALLBACKS[h % FALLBACKS.length];
}

/** Tailwind-клас фону (смужка, крапка) для категорії; без категорії - нейтральний. */
export const categoryColor = (category: string | null | undefined): string => BG[categoryKey(category)];

/** Збережені кольори: назва в нижньому регістрі без пробілів по краях -> ключ палітри. */
export type SavedCategoryColors = ReadonlyMap<string, ServiceCategoryColor>;

export const savedColorMap = (list: readonly ServiceCategoryStyle[] | undefined): SavedCategoryColors =>
  new Map((list ?? []).map((c) => [c.name.trim().toLowerCase(), c.color]));

/** Ключ кольору: збережений вибір користувача має пріоритет, інакше авто. */
export function categoryKeyWith(category: string | null | undefined, saved: SavedCategoryColors): CategoryKey {
  const name = category?.trim().toLowerCase();
  return (name ? saved.get(name) : undefined) ?? categoryKey(category);
}

/** Tailwind-клас фону з урахуванням збережених кольорів. */
export const categoryColorWith = (category: string | null | undefined, saved: SavedCategoryColors): string => BG[categoryKeyWith(category, saved)];

/** Клас фону для ключа палітри (для swatch-ів). */
export const colorClass = (key: CategoryKey): string => BG[key];
