import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";
import { getMessages } from "@/lib/i18n/messages";
import { setI18nFallback } from "@/lib/i18n/provider";

// Чинні екрани рендеряться без провайдера: за замовчуванням uk (очікування тестів не змінюються).
setI18nFallback({ locale: "uk", messages: getMessages("uk"), timeZone: "Europe/Kyiv", currency: "UAH" });

// findBy*/waitFor: 1 с за замовчуванням мало на завантаженій машині (mock-аналітика, повний прогін); перевірки не слабшають.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());
