import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { LOCALES, currentLocale } from "@/i18n";
import { saveLocale } from "@/i18n/storage";
import { colors, fonts, space } from "@/theme";
import { Chip } from "@/ui";

/** Перемикач мови (English / Українська): діє миттєво, вибір зберігається на пристрої. Назви мов - рідними мовами в обох локалях. */
export function LanguageSwitcher() {
  const { t } = useTranslation();
  const active = currentLocale();
  return (
    <View style={s.row} accessibilityRole="radiogroup">
      <Text style={s.label}>{t("language.title")}</Text>
      <View style={s.chips}>
        {LOCALES.map((l) => (
          <Chip key={l} label={t(`language.${l}`)} selected={l === active} onPress={() => void saveLocale(l)} />
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  label: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.muted },
  chips: { flexDirection: "row", gap: space.sm },
});
