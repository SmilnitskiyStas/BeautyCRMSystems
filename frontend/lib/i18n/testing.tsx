import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Currency, Locale } from "./config";
import { getMessages } from "./messages";
import { I18nProvider } from "./provider";

/** `render` з провайдером i18n; за замовчуванням uk. */
export function renderWithI18n(ui: ReactElement, opts: { locale?: Locale; timeZone?: string; currency?: Currency } = {}) {
  const { locale = "uk", ...rest } = opts;
  return render(
    <I18nProvider locale={locale} messages={getMessages(locale)} {...rest}>
      {ui}
    </I18nProvider>,
  );
}
