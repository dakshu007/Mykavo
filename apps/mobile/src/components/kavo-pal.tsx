/**
 * Kavo, the character: MyKavo's avatar in the app, as on the web.
 *
 * It blinks and gives a small hop now and then; `busy` makes it look left and
 * right while Kavo works. All of it is React Native's own Animated on the
 * native driver: no worklets, nothing on the JS thread, and it stands still
 * for reduced motion.
 */

import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, PixelRatio, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import {
  bodyRows,
  EYES,
  EYES_Y,
  hatFor,
  MOUTH,
  MOUTH_Y,
  outlinePath,
  snapScale,
  SPRITE_COLOURS,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  spritePaths,
  type KavoHat,
} from "@/lib/kavo-sprite";
import { useReducedMotion } from "@/lib/reduced-motion";

const EYES_D = spritePaths(EYES)[0].d;
const MOUTH_D = spritePaths(MOUTH)[0].d;

export function KavoPal({
  size = 40,
  hat,
  busy = false,
  still = false,
  outlined = true,
}: {
  /** Height of the character, outline included. */
  size?: number;
  /** Defaults to the season's hat. */
  hat?: KavoHat;
  busy?: boolean;
  /** Never animate (lists, small marks). */
  still?: boolean;
  outlined?: boolean;
}) {
  const reduced = useReducedMotion();
  const [seasonal] = useState(() => hatFor(new Date()));
  const wearing = hat ?? seasonal;
  const scale = snapScale(size / (SPRITE_HEIGHT + 2), PixelRatio.get());
  const width = (SPRITE_WIDTH + 2) * scale;
  const height = (SPRITE_HEIGHT + 2) * scale;

  const art = useMemo(() => {
    const rows = bodyRows(wearing);
    return { paths: spritePaths(rows), outline: outlinePath(rows) };
  }, [wearing]);

  // useState, not useRef().current: a ref may not be read during render.
  const [hop] = useState(() => new Animated.Value(0));
  const [lids] = useState(() => new Animated.Value(1));
  const [look] = useState(() => new Animated.Value(0));
  const moving = !reduced && !still;

  useEffect(() => {
    hop.setValue(0);
    lids.setValue(1);
    look.setValue(0);
    if (!moving) return;
    const to = (value: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(value, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop = busy
      ? Animated.loop(
          Animated.sequence([
            to(look, -1, 180),
            Animated.delay(520),
            to(look, 1, 260),
            Animated.delay(520),
            to(look, 0, 180),
            Animated.parallel([to(hop, 1, 130), to(lids, 0.15, 90)]),
            Animated.parallel([to(hop, 0, 150), to(lids, 1, 90)]),
          ]),
        )
      : Animated.loop(
          Animated.sequence([
            Animated.delay(2600),
            to(lids, 0.15, 80),
            to(lids, 1, 100),
            Animated.delay(2100),
            to(hop, 1, 140),
            to(hop, 0, 160),
            Animated.delay(900),
            to(lids, 0.15, 80),
            to(lids, 1, 100),
          ]),
        );
    loop.start();
    return () => loop.stop();
  }, [moving, busy, hop, lids, look]);

  const viewBox = `-1 -1 ${SPRITE_WIDTH + 2} ${SPRITE_HEIGHT + 2}`;
  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        width,
        height,
        transform: [{ translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -scale * 1.5] }) }],
      }}
    >
      <Svg width={width} height={height} viewBox={viewBox}>
        {outlined ? <Path d={art.outline} fill={SPRITE_COLOURS.K} /> : null}
        {art.paths.map((p) => (
          <Path key={p.fill} d={p.d} fill={p.fill} />
        ))}
      </Svg>
      <View style={{ position: "absolute", left: scale, top: (MOUTH_Y + 1) * scale }}>
        <Svg width={SPRITE_WIDTH * scale} height={2 * scale} viewBox={`0 0 ${SPRITE_WIDTH} 2`}>
          <Path d={MOUTH_D} fill={SPRITE_COLOURS.K} />
        </Svg>
      </View>
      <Animated.View
        style={{
          position: "absolute",
          left: scale,
          top: (EYES_Y + 1) * scale,
          transform: [
            { translateX: look.interpolate({ inputRange: [-1, 1], outputRange: [-scale, scale] }) },
            { scaleY: lids },
          ],
        }}
      >
        <Svg width={SPRITE_WIDTH * scale} height={3 * scale} viewBox={`0 0 ${SPRITE_WIDTH} 3`}>
          <Path d={EYES_D} fill={SPRITE_COLOURS.K} />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
}
