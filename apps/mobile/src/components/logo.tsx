/**
 * MyKavo logomark: the original gold mark, a page split by a chevron with a
 * five-ray spark bursting out of it. Same geometry as the website.
 */

import { View, Text, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

import { LOGO_GOLD, LOGO_VIEWBOX, PAGE_PATH, SPARK_PATH } from "@/lib/logo-paths";
import { fonts } from "@/lib/theme";

export function LogoMark({
  size = 28,
  color = LOGO_GOLD,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox={LOGO_VIEWBOX} fill="none">
      <Path d={PAGE_PATH} fill={color} />
      <Path d={SPARK_PATH} fill={color} />
    </Svg>
  );
}

export function Logo({
  markSize = 26,
  markColor = LOGO_GOLD,
  wordmarkColor,
  style,
}: {
  markSize?: number;
  markColor?: string;
  wordmarkColor: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 8 }, style]}>
      <LogoMark size={markSize} color={markColor} />
      <Text
        style={{
          fontFamily: fonts.bodySemiBold,
          fontSize: 17,
          letterSpacing: -0.3,
          color: wordmarkColor,
        }}
      >
        MyKavo
      </Text>
    </View>
  );
}
