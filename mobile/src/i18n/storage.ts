import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Locale } from "./index";
import { chooseLocale, restoreLocale } from "./locale";

/** Прив'язка до AsyncStorage (окремо від `locale.ts`, щоб тести не тягнули нативний модуль). */
export const restoreSavedLocale = (): Promise<Locale> => restoreLocale(AsyncStorage);
export const saveLocale = (locale: Locale): Promise<void> => chooseLocale(locale, AsyncStorage);
