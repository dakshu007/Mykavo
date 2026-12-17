/**
 * The software keyboard's height, 0 while it is down.
 *
 * Plain React Native Keyboard events. This replaces Reanimated's
 * useAnimatedKeyboard, which is deprecated in Reanimated 4 and on Android
 * takes over the window's inset handling (it installs its own insets
 * listener on the root view), which fights the edge-to-edge layout every
 * other screen relies on. Android only sends the "did" events; iOS sends
 * "will" ones early enough to move with the keyboard.
 */

import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (e) => {
      const h = e?.endCoordinates?.height;
      setHeight(typeof h === "number" && Number.isFinite(h) ? h : 0);
    });
    const hide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
