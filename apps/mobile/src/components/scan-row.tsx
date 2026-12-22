/** One scan in a list: how it ended, what started it and how many pages it read. */

import { CircleAlert, CircleCheck, CircleX, LoaderCircle } from "lucide-react-native";
import { Text, View } from "react-native";

import { Row, Small } from "@/components/ui";
import { formatDuration, timeAgo } from "@/lib/format";
import { fonts, scanStatusColors } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { ScanListItem } from "@/lib/types";

type ScanRowData = Pick<ScanListItem, "status" | "triggerType" | "pagesScanned" | "pagesRequested" | "createdAt"> &
  Partial<Pick<ScanListItem, "startedAt" | "completedAt">>;

const triggerLabels: Record<ScanRowData["triggerType"], string> = {
  BASELINE: "Baseline scan",
  MANUAL: "Manual",
  SCHEDULED: "Scheduled",
};

/** "12 pages" when all were read, "10 of 12 pages" when not. */
function pagesLabel({ pagesScanned, pagesRequested }: ScanRowData): string {
  const count = pagesScanned === pagesRequested ? `${pagesRequested}` : `${pagesScanned} of ${pagesRequested}`;
  return `${count} ${pagesRequested === 1 ? "page" : "pages"}`;
}

export function ScanRow({ scan, title, onPress }: { scan: ScanRowData; /** The website, where rows are from several. */ title?: string; onPress: () => void }) {
  const { palette } = useTheme();
  const status = scanStatusColors(palette, scan.status);
  const Icon = scan.status === "FAILED" ? CircleX : scan.status === "PARTIAL" ? CircleAlert : scan.status === "COMPLETED" ? CircleCheck : LoaderCircle;
  return (
    <Row
      leading={<Icon size={20} color={status.text} strokeWidth={2} />}
      title={title ?? status.label}
      accessibilityLabel={`${title ? `${title}, ` : ""}${status.label}, ${triggerLabels[scan.triggerType]}`}
      caption={
        <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: palette.inkSecondary }}>
          {title ? <Text style={{ fontFamily: fonts.bodyMedium, color: status.text }}>{`${status.label}  `}</Text> : null}
          {`${triggerLabels[scan.triggerType]}, ${pagesLabel(scan)}`}
        </Text>
      }
      trailing={
        <View style={{ alignItems: "flex-end" }}>
          <Small color={palette.inkFaint}>{timeAgo(scan.createdAt)}</Small>
          {scan.startedAt && scan.completedAt ? <Small color={palette.inkFaint}>{formatDuration(scan.startedAt, scan.completedAt)}</Small> : null}
        </View>
      }
      onPress={onPress}
    />
  );
}
