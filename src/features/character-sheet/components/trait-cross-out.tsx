import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { STRIKE_X0, STRIKE_X1, strikeLines } from '@/data/ancestry-trait-regions';
import type { StrikeMark } from '@/lib/library';

/**
 * The mixed-ancestry CROSS-OUT (#265/#276 item 3): a BLACK strikethrough on each line of the trait the
 * player did NOT take. Like EnabledCorner, it's an overlay drawn at the card's authoring size — NOT
 * baked into the bitmap — so it rides the slot transform and follows the card through every carousel
 * animation. Line positions are the owner-measured per-line marks; no dim, no red.
 *
 * PERF (#328): drawn with PLAIN VIEWS (solid-colour bars), NOT an react-native-svg canvas — same reason
 * as EnabledCorner (one composited SVG per overlaid card under the float-menu dim tanked framerate).
 * The strikes are horizontal lines, so a rounded-cap <View> bar per line is pixel-faithful to the old
 * SVG <Line> (same x-range, y, stroke width, round caps). Memoized on its props.
 */
export const TraitCrossOut = memo(function TraitCrossOut({ width, height, catalogId, crossedTrait, marks }: { width: number; height: number; catalogId?: string; crossedTrait: 1 | 2; /** v0.50.8: lines an author drew over a whole-picture ancestry, used instead of the measured ones. */ marks?: readonly StrikeMark[] }) {
  const lines: StrikeMark[] = marks ? [...marks] : catalogId ? strikeLines(catalogId, crossedTrait).map((y) => ({ y, x0: STRIKE_X0, x1: STRIKE_X1 })) : [];
  if (!lines.length) return null;
  const sw = Math.max(2, height * 0.0055);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {lines.map(({ y, x0, x1 }, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: width * x0,
            top: y * height - sw / 2,
            width: width * (x1 - x0),
            height: sw,
            borderRadius: sw / 2, // round caps, like the SVG strokeLinecap="round"
            backgroundColor: '#0A0A0A',
          }}
        />
      ))}
    </View>
  );
});
