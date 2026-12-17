/**
 * MyKavo mobile design tokens.
 *
 * Refreshed for the "warm canvas" look (cream #FBFAF3 / #F3F1E6, ink
 * #151515, MyKavo yellow for accents and the active state), with a warm
 * graphite dark mode. Status colours still mirror the dashboard's `--fx-*`
 * tokens so a severity reads the same on the phone and at a desk.
 *
 * Direct port of the dashboard `--fx-*` CSS variables in
 * apps/web/src/app/globals.css (the authoritative source). If a value changes
 * there, change it here. The landing "v4 bright gold" palette (login screens)
 * is ported from apps/web/src/components/landing/style.ts and is identical in
 * light and dark, exactly like the marketing site.
 */

export type ThemeName = "light" | "dark";

export interface FxPalette {
  canvas: string;
  surface: string;
  card: string;
  ink: string;
  inkSecondary: string;
  inkFaint: string;
  inkInverse: string;
  inkHover: string;
  line: string;
  panel: string;
  primary: string;
  primaryHover: string;
  primarySoft: string;
  primaryContrast: string;
  /**
   * Text/border gold. `primary` is a BACKGROUND-only colour: #ffd400 on white
   * is 1.39:1, far under AA, so gold text must use this instead. Mirrors
   * --fx-accent on the web (dark mode can use the bright gold directly).
   */
  accent: string;
  /** Data-mark gold - the only gold step that clears 3:1 in BOTH themes. */
  chartGold: string;
  success: string;
  successSoft: string;
  successStrong: string;
  warning: string;
  warningSoft: string;
  warningStrong: string;
  orange: string;
  orangeSoft: string;
  orangeStrong: string;
  critical: string;
  criticalSoft: string;
  criticalStrong: string;
  info: string;
  infoSoft: string;
  /**
   * Usage-meter middle fill. Its own token because neither warningStrong (a
   * normal-vision deltaE of 9.1 from criticalStrong - the two read as one
   * colour) nor chartGold (2.96:1 on its track, under the 3:1 WCAG 1.4.11
   * floor for non-text UI) clears both constraints. Matches
   * --fx-meter-warning in apps/web/src/app/globals.css.
   */
  meterWarning: string;
  chartAmber: string;
  chartViolet: string;
  /** [start, mid, end] stops of the coral stat-tile gradient (135deg on web). */
  gradientCoral: [string, string, string];
  /** [start, mid, end] stops of the mint stat-tile gradient (135deg on web). */
  gradientMint: [string, string, string];
  /** Floating circular header buttons and the round bar button. */
  chrome: string;
  /** Translucent fill of the floating bar where native liquid glass is unavailable. */
  glassTint: string;
  /** Hairline around glass surfaces. */
  glassBorder: string;
  /** Top highlight of the glass sheen gradient (fades to transparent). */
  glassSheen: string;
  /** Soft surface for Kavo's answers (the assistant card). */
  bubble: string;
  /** Shadow colour: warm ink, never pure black on the cream canvas. */
  shadow: string;
}

export const lightPalette: FxPalette = {
  canvas: "#fbfaf3",
  surface: "#f3f1e6",
  card: "#ffffff",
  ink: "#151515",
  inkSecondary: "#64645a",
  inkFaint: "#86867a",
  inkInverse: "#ffffff",
  inkHover: "#000000",
  line: "#e7e4d8",
  panel: "#16181d",
  primary: "#ffd400",
  primaryHover: "#ffcf00",
  primarySoft: "#fff3b0",
  primaryContrast: "#151515",
  accent: "#7a5c00",
  chartGold: "#b8860b",
  success: "#16a34a",
  successSoft: "#e5f6ec",
  successStrong: "#147a3a",
  warning: "#f59e0b",
  warningSoft: "#fdf3e0",
  warningStrong: "#b45309",
  orange: "#f97316",
  orangeSoft: "#feeee2",
  orangeStrong: "#c2410c",
  critical: "#e5484d",
  criticalSoft: "#fdeaeb",
  criticalStrong: "#b91c1c",
  info: "#666c7a",
  infoSoft: "#eef0f3",
  meterWarning: "#a67908",
  chartAmber: "#d97706",
  chartViolet: "#7c3aed",
  gradientCoral: ["#fde5d8", "#f6e3cf", "#fbc7b6"],
  gradientMint: ["#e4f4e6", "#d9f0e4", "#c4e8d6"],
  chrome: "#ffffff",
  glassTint: "rgba(255,255,255,0.86)",
  glassBorder: "rgba(21,21,21,0.08)",
  glassSheen: "rgba(255,255,255,0.95)",
  bubble: "#f3f1e6",
  shadow: "#2a2410",
};

export const darkPalette: FxPalette = {
  canvas: "#121210",
  surface: "#1a1a17",
  card: "#1f1f1b",
  ink: "#f2f1ea",
  inkSecondary: "#b3b2a6",
  inkFaint: "#8c8b80",
  inkInverse: "#151515",
  inkHover: "#ffffff",
  line: "#2c2b26",
  panel: "#16181d",
  primary: "#ffd400",
  primaryHover: "#ffe14d",
  primarySoft: "#3a2f00",
  primaryContrast: "#151515",
  accent: "#ffd400",
  chartGold: "#b8860b",
  success: "#34c979",
  successSoft: "#122b1d",
  successStrong: "#5fd695",
  warning: "#f5a623",
  warningSoft: "#2e2410",
  warningStrong: "#f0b750",
  orange: "#fb8b47",
  orangeSoft: "#33200f",
  orangeStrong: "#ffa06b",
  critical: "#f16a6f",
  criticalSoft: "#371b1e",
  criticalStrong: "#ff9298",
  info: "#9aa3b2",
  infoSoft: "#232833",
  meterWarning: "#ffd400",
  chartAmber: "#f0b750",
  chartViolet: "#a78bfa",
  gradientCoral: ["#39262c", "#33281f", "#3d2823"],
  gradientMint: ["#12302c", "#15302a", "#123a33"],
  chrome: "#252521",
  glassTint: "rgba(37,37,33,0.88)",
  glassBorder: "rgba(255,255,255,0.10)",
  glassSheen: "rgba(255,255,255,0.08)",
  bubble: "#1b1b18",
  shadow: "#000000",
};

/** Landing v4 "bright gold" palette - fixed, never theme-dependent. */
export const gold = {
  canvas: "#FBFAF3",
  paper: "#F3F1E6",
  elevated: "#FFFFFF",
  ink: "#151515",
  gold: "#FFD400",
  goldSoft: "#FFF3B0",
  dim: "#6B6B60",
  boneSoft: "#E9EBDF",
  dimOnDark: "#9C9E93",
} as const;

/** Radii from the web @theme block. */
export const radius = {
  card: 26,
  tile: 18,
  field: 14,
  /** List-row thumbnails (the reference's rounded-square previews). */
  thumb: 16,
  pill: 9999,
} as const;

/**
 * Font families registered in app/_layout.tsx via useFonts.
 * Body = DM Sans (the site's font for everyone without Google Sans installed),
 * headings = Poppins (site-wide h1/h2 rule), mono = Geist Mono (URLs, hashes,
 * HTTP statuses - "precise/technical" data).
 */
export const fonts = {
  body: "DMSans_400Regular",
  bodyMedium: "DMSans_500Medium",
  bodySemiBold: "DMSans_600SemiBold",
  bodyBold: "DMSans_700Bold",
  heading: "Poppins_500Medium",
  headingSemiBold: "Poppins_600SemiBold",
  mono: "GeistMono_400Regular",
  monoMedium: "GeistMono_500Medium",
} as const;

/** Type scale (web docs/DESIGN_SYSTEM.md, adapted for handset). */
export const type = {
  /** Large page title (the reference's "All tasks"). */
  display: { fontFamily: fonts.heading, fontSize: 32, lineHeight: 40, letterSpacing: -0.6 },
  /** The centred title between the floating header buttons. */
  headerTitle: { fontFamily: fonts.headingSemiBold, fontSize: 21, lineHeight: 28, letterSpacing: -0.3 },
  h1: { fontFamily: fonts.heading, fontSize: 30, lineHeight: 36, letterSpacing: -0.5 },
  h2: { fontFamily: fonts.heading, fontSize: 23, lineHeight: 30, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.headingSemiBold, fontSize: 18, lineHeight: 25 },
  cardTitle: { fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  micro: { fontFamily: fonts.bodySemiBold, fontSize: 11, lineHeight: 16, letterSpacing: 0.9 },
  badge: { fontFamily: fonts.bodySemiBold, fontSize: 12, lineHeight: 16 },
  chip: { fontFamily: fonts.bodySemiBold, fontSize: 11, lineHeight: 14 },
  status: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
} as const;

export type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type WebsiteStatus = "PENDING" | "DISCOVERING" | "BASELINING" | "ACTIVE" | "PAUSED" | "ERROR";
export type ScanStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED";
export type ChangeStatus = "NEW" | "REVIEWED" | "APPROVED" | "RESOLVED" | "IGNORED";
export type ChangeCategory =
  | "AVAILABILITY"
  | "VISUAL"
  | "SEO"
  | "CONTENT"
  | "LINKS"
  | "SCRIPT"
  | "PERFORMANCE"
  | "CONVERSION";

/** SeverityBadge colors: chip background / text / dot (mirrors ui/badge.tsx). */
export function severityColors(p: FxPalette, severity: Severity): { bg: string; text: string; dot: string; label: string } {
  switch (severity) {
    case "CRITICAL":
      return { bg: p.criticalSoft, text: p.criticalStrong, dot: p.critical, label: "Critical" };
    case "HIGH":
      return { bg: p.orangeSoft, text: p.orangeStrong, dot: p.orange, label: "High" };
    case "MEDIUM":
      return { bg: p.warningSoft, text: p.warningStrong, dot: p.warning, label: "Medium" };
    case "LOW":
      return { bg: p.primarySoft, text: p.accent, dot: p.primary, label: "Low" };
    case "INFO":
      return { bg: p.infoSoft, text: p.info, dot: p.info, label: "Info" };
  }
}

/** WebsiteStatusBadge: dot + colored text, no chip background. */
export function websiteStatusColors(p: FxPalette, status: WebsiteStatus): { dot: string; text: string; label: string } {
  switch (status) {
    case "PENDING":
      return { dot: p.primary, text: p.accent, label: "Ready to baseline" };
    case "DISCOVERING":
      return { dot: p.warning, text: p.warningStrong, label: "Discovering" };
    case "BASELINING":
      return { dot: p.warning, text: p.warningStrong, label: "Baselining" };
    case "ACTIVE":
      return { dot: p.success, text: p.successStrong, label: "Monitoring" };
    case "PAUSED":
      return { dot: p.inkFaint, text: p.inkFaint, label: "Paused" };
    case "ERROR":
      return { dot: p.critical, text: p.criticalStrong, label: "Error" };
  }
}

/** ScanStatusBadge: filled chip, no dot. */
export function scanStatusColors(p: FxPalette, status: ScanStatus): { bg: string; text: string; label: string } {
  switch (status) {
    case "QUEUED":
      return { bg: p.infoSoft, text: p.info, label: "Queued" };
    case "RUNNING":
      return { bg: p.primarySoft, text: p.accent, label: "Running" };
    case "COMPLETED":
      return { bg: p.successSoft, text: p.successStrong, label: "Completed" };
    case "PARTIAL":
      return { bg: p.warningSoft, text: p.warningStrong, label: "Partial" };
    case "FAILED":
      return { bg: p.criticalSoft, text: p.criticalStrong, label: "Failed" };
  }
}

/** ChangeStatusBadge: small filled chip, no dot. */
export function changeStatusColors(p: FxPalette, status: ChangeStatus): { bg: string; text: string; label: string } {
  switch (status) {
    case "NEW":
      return { bg: p.primarySoft, text: p.accent, label: "New" };
    case "REVIEWED":
      return { bg: p.infoSoft, text: p.info, label: "Reviewed" };
    case "APPROVED":
      return { bg: p.successSoft, text: p.successStrong, label: "Approved" };
    case "RESOLVED":
      return { bg: p.successSoft, text: p.successStrong, label: "Resolved" };
    case "IGNORED":
      return { bg: p.infoSoft, text: p.info, label: "Ignored" };
  }
}

export const categoryLabels: Record<ChangeCategory, string> = {
  AVAILABILITY: "Availability",
  VISUAL: "Visual",
  SEO: "SEO",
  CONTENT: "Content",
  LINKS: "Links",
  SCRIPT: "Scripts",
  PERFORMANCE: "Performance",
  CONVERSION: "Conversion",
};

/** Card shadow (approximation of --fx-shadow-card for native surfaces). */
export function cardShadow(theme: ThemeName) {
  return {
    shadowColor: theme === "dark" ? "#000000" : "#2a2410",
    shadowOpacity: theme === "dark" ? 0.4 : 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  } as const;
}

/** The soft lift under floating chrome: header circles, the bar, the FAB. */
export function floatShadow(theme: ThemeName, strong = false) {
  return {
    shadowColor: theme === "dark" ? "#000000" : "#2a2410",
    shadowOpacity: theme === "dark" ? 0.5 : strong ? 0.16 : 0.1,
    shadowRadius: strong ? 24 : 16,
    shadowOffset: { width: 0, height: strong ? 10 : 6 },
    elevation: strong ? 10 : 5,
  } as const;
}
