/**
 * The easing curve shared by everything that moves during a tab switch.
 *
 * Separate from tab-transition.ts only because this imports react-native:
 * that pulls Flow-typed source the test runner cannot parse, and the rules in
 * tab-transition.ts are the ones worth unit-testing. One constant, one file,
 * so the screen and the tab bar's indicator cannot drift onto different
 * curves - which is exactly what they had done.
 */

import { Easing } from "react-native";
import { Easing as UIEasing } from "react-native-reanimated";

/**
 * Decelerating. The movement is already initiated by a tap, a fling or a
 * finger leaving the pill, so it should arrive and settle rather than wind up
 * first.
 */
export const TAB_EASING = Easing.out(Easing.cubic);

/**
 * The same curve for Reanimated, which runs it on the UI thread: the tab
 * bar's capsule. Same shape and duration as the page, so the two land
 * together.
 */
export const TAB_EASING_UI = UIEasing.out(UIEasing.cubic);
