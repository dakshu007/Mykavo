/** The signed-in person: their picture when there is one, otherwise a letter on yellow. */

import { Image } from "expo-image";
import { Text, View } from "react-native";

import { authedImageSource } from "@/lib/api";
import { fonts } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

export function UserAvatar({ name, image, size = 36 }: { name: string; image?: string | null; size?: number }) {
  const { palette } = useTheme();
  if (image) {
    return (
      <Image
        source={image.startsWith("http") ? { uri: image } : authedImageSource(image)}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: palette.surface }}
        contentFit="cover"
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: palette.primary,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bodySemiBold, fontSize: size * 0.44, color: palette.primaryContrast }}>
        {name.trim().charAt(0).toUpperCase() || "?"}
      </Text>
    </View>
  );
}
