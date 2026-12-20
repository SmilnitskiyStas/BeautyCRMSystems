import { useCallback, useState } from "react";
import { View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { localStore } from "@/services";
import type { AppointmentRecord } from "@/storage/tokenStore";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { formatWhen } from "@/lib/format";
import { setPrefs, usePrefs } from "@/settings/prefs";
import { visitHistory } from "@/features/home/nudgeLogic";
import { space } from "@/theme";
import { Body, Button, Chip, H1, Label, Row, Screen } from "@/ui";

/** «Мій акаунт»: мова, формат часу, нагадування оновити стиль, історія минулих візитів (локальна, без токенів). */
export default function AccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const timeFormat = usePrefs((p) => p.timeFormat);
  const nudge = usePrefs((p) => p.styleNudge);
  const [items, setItems] = useState<AppointmentRecord[]>([]);

  useFocusEffect(
    useCallback(() => {
      void localStore.listAppointments().then(setItems).catch(() => setItems([]));
    }, []),
  );

  const history = visitHistory(items);

  return (
    <Screen>
      <H1>{t("account.title")}</H1>
      <LanguageSwitcher />

      <View style={{ gap: space.sm }}>
        <Label>{t("account.timeFormat")}</Label>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Chip label={t("account.h24")} selected={timeFormat === "24"} onPress={() => setPrefs({ timeFormat: "24" })} />
          <Chip label={t("account.h12")} selected={timeFormat === "12"} onPress={() => setPrefs({ timeFormat: "12" })} />
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <Label>{t("account.styleNudge")}</Label>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Chip label={t("account.on")} selected={nudge} onPress={() => setPrefs({ styleNudge: true, nudgeDismissed: null })} />
          <Chip label={t("account.off")} selected={!nudge} onPress={() => setPrefs({ styleNudge: false })} />
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <Label>{t("account.historyTitle")}</Label>
        {history.length === 0 ? <Body muted>{t("account.historyEmpty")}</Body> : null}
        {history.map((r) => (
          <Row key={r.localId} title={r.serviceName} subtitle={`${r.locationName} · ${formatWhen(r.startsAt)}`} right={t(`appointments.status.${r.status ?? "completed"}`, { defaultValue: "" })} onPress={() => router.push("/appointments")} />
        ))}
        <Button title={t("account.historyAll")} variant="secondary" onPress={() => router.push("/appointments")} />
      </View>
    </Screen>
  );
}
