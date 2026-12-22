/** A small ring in a status colour: how serious a row is, before you read it. */

import { View } from "react-native";

import { severityColors, type Severity } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { HealthState } from "@/lib/types";

function Ring({ colour, solid }: { colour: string; solid: boolean }) {
  return (
    <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colour, alignItems: "center", justifyContent: "center" }}>
      {solid ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colour }} /> : null}
    </View>
  );
}

export function SeverityRing({ severity }: { severity: Severity }) {
  const { palette } = useTheme();
  const colour = severity === "LOW" ? palette.chartGold : severityColors(palette, severity).dot;
  return <Ring colour={colour} solid={severity === "CRITICAL" || severity === "HIGH"} />;
}

export function HealthRing({ health }: { health: HealthState }) {
  const { palette } = useTheme();
  if (health === "up") return <Ring colour={palette.success} solid={false} />;
  if (health === "down") return <Ring colour={palette.critical} solid />;
  return <Ring colour={palette.inkFaint} solid={false} />;
}
