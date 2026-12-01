import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useTranslation } from "react-i18next";
import { localStore } from "@/services";
import type { AppointmentRecord } from "@/storage/tokenStore";
import { shortDateLabel } from "@/lib/dates";
import { setPrefs, usePrefs } from "@/settings/prefs";
import { colors, fonts, radius, space } from "@/theme";
import { Button } from "@/ui";
import { daysSince, styleNudgeCandidate } from "./nudgeLogic";

/** Підказка на головній: давно не були на візиті (локальна історія записів) -> «час оновити стиль». */
export function StyleNudge() {
  const { t } = useTranslation();
  const enabled = usePrefs((p) => p.styleNudge);
  const dismissed = usePrefs((p) => p.nudgeDismissed);
  const [items, setItems] = useState<AppointmentRecord[]>([]);

  useFocusEffect(
    useCallback(() => {
      void localStore.listAppointments().then(setItems).catch(() => setItems([]));
    }, []),
  );

  const last = enabled ? styleNudgeCandidate(items, new Date(), dismissed) : null;
  if (!last) return null;
  return (
    <View style={s.box} accessibilityRole="alert">
      <Text style={s.title}>{t("nudge.title")}</Text>
      <Text style={s.body}>
        {t("nudge.body", { n: daysSince(last.startsAt), service: last.serviceName, date: shortDateLabel(last.startsAt) ?? "" })}
      </Text>
      <Button title={t("nudge.dismiss")} variant="secondary" onPress={() => setPrefs({ nudgeDismissed: last.localId })} />
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: colors.tint, borderRadius: radius.md, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: colors.primary },
  title: { fontFamily: fonts.heading, fontSize: 17, color: colors.primary },
  body: { fontFamily: fonts.body, fontSize: 14, color: colors.text },
});
