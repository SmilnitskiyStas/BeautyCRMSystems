/**
 * Дизайн-токени mobile = «зелена» палітра нового стилю сайту (Stitch):
 * frontend/app/(dashboard)/beauty/beauty.css (--accent, --page, --ink, --radius-*, --shadow-*, t-* типографіка)
 * + статусні кольори з компонентів адмінки (#8A1F1F, #145A32, #5C3900 ...).
 * Шрифти: Onest (заголовки), Inter (текст). Мінімальна ціль дотику 44.
 */
export const colors = {
  /** --accent */
  primary: "#466152",
  /** --accent-dark: натиснутий стан, акценти поверх tint */
  primaryDark: "#364D40",
  /** --on-accent */
  onPrimary: "#FFFFFF",
  /** --accent-soft / --primary-container */
  primarySoft: "#5E7A6A",
  /** --tint: фон вибраних/доступних елементів (календар, бейджі) */
  tint: "#EDF2EF",
  /** --primary-fixed */
  primaryFixed: "#CBEAD6",
  /** --page */
  bg: "#FEF8F5",
  surface: "#FFFFFF",
  /** --surface-low / --surface-container */
  surfaceLow: "#F8F2EF",
  surfaceContainer: "#F2EDE9",
  /** --ink */
  text: "#1D1B19",
  /** --muted */
  muted: "#5B625D",
  /** --line-strong: рамки полів і карток */
  border: "#C2C8C2",
  /** --line: роздільники */
  line: "#EDE7E4",
  /** --focus-ring */
  focus: "#1F3A2C",
  /** --promo / --secondary */
  promo: "#8A4E3C",
  /** статуси (як в адмінці): помилка / успіх / попередження */
  danger: "#8A1F1F",
  dangerBg: "#FBE4E4",
  success: "#145A32",
  successBg: "#DDF3E6",
  warning: "#5C3900",
  warningBg: "#FFF1CC",
  /** затемнення під модалками (на основі --ink) */
  scrim: "rgba(29,27,25,0.45)",
  scrimStrong: "rgba(0,0,0,0.85)",
  black: "#000000",
  white: "#FFFFFF",
};

/** Кольори категорій послуг (--cat-*). */
export const categoryColors = ["#3F7D4F", "#7B4FA6", "#B5573A", "#A07A1C", "#2A7C85", "#3F67A8", "#AD4A78", "#6F7A2A", "#5C6678"];

export const fonts = {
  body: "Inter_400Regular",
  bodyMedium: "Inter_600SemiBold",
  heading: "Onest_600SemiBold",
};

/** Типографіка з t-* класів сайту (px, line-height). */
export const type = {
  headlineLg: { fontFamily: fonts.heading, fontSize: 36, lineHeight: 44, letterSpacing: -0.72 },
  headlineSm: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 28, letterSpacing: -0.2 },
  titleMd: { fontFamily: fonts.heading, fontSize: 16, lineHeight: 24 },
  bodyMd: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  bodySm: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18 },
  labelLg: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20 },
  labelMd: { fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 16, letterSpacing: 0.12 },
  labelSm: { fontFamily: fonts.bodyMedium, fontSize: 11, lineHeight: 14, letterSpacing: 0.44 },
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
/** --radius-sm/md/lg = 0.5/1/1.5rem; pill - для круглих елементів */
export const radius = { sm: 8, md: 16, lg: 24, pill: 999 };

/** --shadow-card / --shadow-soft (RN: shadow* для iOS + elevation для Android). */
export const shadows = {
  card: { shadowColor: "#2B2927", shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  soft: { shadowColor: "#000000", shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
} as const;

export const TOUCH = 44;
