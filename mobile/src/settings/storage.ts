import AsyncStorage from "@react-native-async-storage/async-storage";
import { restorePrefs, startPrefsPersistence } from "./prefs";

/** Прив'язка до AsyncStorage (окремо від `prefs.ts`, щоб тести не тягнули нативний модуль). */
export const restoreSavedPrefs = () => restorePrefs(AsyncStorage);
export const startSavingPrefs = () => startPrefsPersistence(AsyncStorage);
