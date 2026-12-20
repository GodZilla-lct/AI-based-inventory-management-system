import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { C, EASE, R, onPalette, useMood } from '../theme';

const ease = Easing.bezier(...EASE);

export const Card = ({ style, children }) => <View style={[s.card, style]}>{children}</View>;
export const H1 = ({ children, style }) => <Text accessibilityRole="header" style={[s.h1, style]}>{children}</Text>;
export const H2 = ({ children, style }) => <Text accessibilityRole="header" style={[s.h2, style]}>{children}</Text>;
export const Muted = ({ children, style }) => <Text style={[s.muted, style]}>{children}</Text>;

export function Button({ title, onPress, variant = 'dark', disabled, loading, style, accessibilityLabel }) {
  const v = { dark: [C.fill, C.onFill], accent: [C.accent, C.onAccent], ghost: [C.card, C.ink] }[variant];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || title} accessibilityState={{ disabled: Boolean(disabled || loading) }} disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: v[0], opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }, variant === 'ghost' && { borderWidth: 1, borderColor: C.line2 }, style]}>
      {loading ? <ActivityIndicator color={v[1]} /> : <Text style={[s.btnText, { color: v[1] }]}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, tone }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[s.chip, selected && { backgroundColor: C.fill, borderColor: C.fill }, tone === 'warn' && !selected && { borderColor: C.warn }]}>
      <Text style={[s.chipText, selected && { color: C.onFill }]}>{label}</Text>
    </Pressable>
  );
}

const tones = () => ({ ok: [C.okBg, C.ok], warn: [C.warnBg, C.warn], crit: [C.critBg, C.crit], info: [C.infoBg, C.info], neutral: [C.raised, C.ink2], accent: [C.accentSoft, C.accentInk] });
/** Status tag: shape and word, never colour alone. */
export const Badge = ({ tone = 'neutral', children }) => <View style={[s.badge, { backgroundColor: tones()[tone][0] }]}><Text style={{ color: tones()[tone][1], fontWeight: '500', fontSize: 12 }}>{children}</Text></View>;
export const SEVERITY = { critical: ['■', 'crit'], warning: ['▲', 'warn'], info: ['◆', 'info'] };
/** Alert row: a shape in the severity colour on a quiet surface. */
const SEVERITY_WORD = { critical: 'Critical', warning: 'Warning', info: 'Info' };
/** Alert row: a shape in the severity colour on a quiet surface. Read alerts lose the fill instead of fading,
 * so their text keeps full contrast. With onPress it is one button that screen readers announce in full. */
export function AlertRow({ severity, title, message, read, onPress, style }) {
  const [mark, key] = SEVERITY[severity] || SEVERITY.info;
  const label = `${read === false ? 'Unread. ' : ''}${SEVERITY_WORD[severity] || 'Info'}: ${title}${message ? `. ${message}` : ''}`;
  const body = (
    <>
      <Text style={{ color: C[key], fontSize: 12, width: 16, textAlign: 'center' }} importantForAccessibility="no">{mark}</Text>
      <View style={{ flex: 1 }}><Text style={{ fontWeight: read ? '400' : '600', color: C.ink }}>{title}</Text>{message ? <Muted>{message}</Muted> : null}</View>
      {read === false && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent }} />}
    </>
  );
  const look = [s.row, { padding: 12, borderRadius: R.md, gap: 12, minHeight: 48 }, read ? { borderWidth: 1, borderColor: C.line2 } : { backgroundColor: C.raised }, style];
  if (!onPress) return <View style={look} accessible accessibilityLabel={label}>{body}</View>;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={read === false ? 'Marks it read' : undefined} style={({ pressed }) => [...look, { opacity: pressed ? 0.85 : 1 }]}>{body}</Pressable>;
}
export const Loading = () => <View style={{ padding: 32 }}><ActivityIndicator color={C.ink} /></View>;
export const ErrorText = ({ children }) => (children ? <View style={s.err} accessibilityLiveRegion="polite"><Text style={{ color: C.crit, fontWeight: '500' }}>{children}</Text></View> : null);

const SunIcon = ({ c }) => <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"><Circle cx="12" cy="12" r="4" stroke={c} strokeWidth="1.5" /><Path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" stroke={c} strokeWidth="1.5" strokeLinecap="round" /></Svg>;
const MoonIcon = ({ c }) => <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"><Path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" stroke={c} strokeWidth="1.5" strokeLinejoin="round" /></Svg>;
const MOOD_LABEL = { auto: 'Auto', day: 'Day', night: 'Night' };

/** Day / night switch: a coin that turns over in 3D. Auto follows the clock. */
export function MoodSwitch({ onDark = false, compact = false }) {
  const { mode, theme, cycle } = useMood();
  const turn = useRef(new Animated.Value(theme === 'night' ? 0 : 1)).current;
  useEffect(() => { Animated.timing(turn, { toValue: theme === 'night' ? 1 : 0, duration: 600, easing: ease, useNativeDriver: true }).start(); }, [theme, turn]);
  const front = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const back = turn.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });
  const c = onDark ? '#FBF8F3' : C.ink;
  const face = { position: 'absolute', width: 18, height: 18, backfaceVisibility: 'hidden' };
  return (
    <Pressable onPress={cycle} accessibilityRole="button" accessibilityLabel={`Mood: ${MOOD_LABEL[mode]}. Tap to change`}
      style={({ pressed }) => [s.row, { height: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: compact ? 0 : 12, gap: 8, borderRadius: R.md, borderWidth: 1, borderColor: onDark ? 'rgba(255,255,255,0.18)' : C.line2, backgroundColor: onDark ? 'transparent' : C.card, transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      <View style={{ width: 18, height: 18 }}>
        <Animated.View style={[face, { transform: [{ perspective: 300 }, { rotateY: front }] }]}><SunIcon c={c} /></Animated.View>
        <Animated.View style={[face, { transform: [{ perspective: 300 }, { rotateY: back }] }]}><MoonIcon c={c} /></Animated.View>
      </View>
      {!compact && <Text style={{ color: c, fontWeight: '500', fontSize: 13 }}>{MOOD_LABEL[mode]}</Text>}
    </Pressable>
  );
}

const ORDER = [0, 2, 1, 4, 3, 5, 1, 0, 4, 2, 5, 3, 2];
const NUDGE = [0, 2, -1, 3, -2, 1, -3, 2, 0, -1, 3, -2];

/** One folded garment drawn as an isometric box: front, top and side faces. Drops in on mount. */
function Fold({ i, si, w, h, d, delay }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 560, delay, easing: ease, useNativeDriver: true }).start(); }, [v, delay]);
  const color = C.fabrics[ORDER[(i + si * 4) % ORDER.length]];
  const dx = NUDGE[(i + si * 5) % NUDGE.length];
  const k = d * 0.5; // projected depth
  return (
    <Animated.View style={{ position: 'absolute', left: dx, bottom: i * h, width: w + k, height: h + k, opacity: v,
      transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-56, 0] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '0deg'] }) }] }}>
      {/* top face */}
      <View style={{ position: 'absolute', left: k / 2, top: 0, width: w, height: k, backgroundColor: color, transform: [{ skewX: '-45deg' }] }}>
        <View style={{ flex: 1, backgroundColor: C.foldTop }} />
      </View>
      {/* side face */}
      <View style={{ position: 'absolute', left: w, top: k / 2, width: k, height: h, backgroundColor: color, transform: [{ skewY: '-45deg' }] }}>
        <View style={{ flex: 1, backgroundColor: C.foldSide }} />
      </View>
      {/* front face */}
      <View style={{ position: 'absolute', left: 0, top: k, width: w, height: h, backgroundColor: color, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h / 2, backgroundColor: 'rgba(0,0,0,0.12)' }} />
      </View>
    </Animated.View>
  );
}

/**
 * Stock on hand as a shelf of folded garments: one stack per location, height in proportion to units.
 * Folds drop in one by one. Decorative stacks pass legend={false}.
 */
export function Shelf({ stacks, maxFolds = 10, height = 120, foldW = 44, foldH = 9, depth = 28, legend = true }) {
  const top = Math.max(1, ...stacks.map((x) => x.units));
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={stacks.map((x) => `${x.label}: ${x.units} units`).join(', ')} style={{ gap: 12 }}>
      <View style={{ height: height + depth, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end' }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: depth / 2, backgroundColor: C.floor, borderRadius: R.sm }} />
        {stacks.map((x, si) => {
          const n = x.units > 0 ? Math.max(1, Math.round((x.units / top) * maxFolds)) : 0;
          return (
            <View key={x.key || x.label} style={{ width: foldW + depth / 2 + 6, height: height + depth / 2, marginBottom: depth / 4 }}>
              {Array.from({ length: n }, (_, i) => <Fold key={i} i={i} si={si} w={foldW} h={foldH} d={depth} delay={si * 120 + i * 45} />)}
            </View>
          );
        })}
      </View>
      {legend && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          {stacks.map((x) => (
            <View key={x.key || x.label} style={{ alignItems: 'center' }}>
              <Text style={{ fontWeight: '500', color: C.ink, fontVariant: ['tabular-nums'] }}>{x.units.toLocaleString()}</Text>
              <Text style={{ fontSize: 12, color: C.muted }}>{x.label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** Fade and rise once on mount, for the main content of a screen. */
export function Rise({ children, delay = 0, style }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 420, delay, easing: ease, useNativeDriver: true }).start(); }, [v, delay]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>{children}</Animated.View>;
}

const makeStyles = () => StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12 },
  h1: { fontSize: 26, fontWeight: '500', color: C.ink, letterSpacing: -0.2 },
  h2: { fontSize: 17, fontWeight: '500', color: C.ink },
  muted: { color: C.muted, fontSize: 13 },
  text: { color: C.ink },
  strong: { color: C.ink, fontWeight: '500' },
  num: { color: C.ink, fontWeight: '500', fontVariant: ['tabular-nums'] },
  btn: { minHeight: 48, borderRadius: R.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontWeight: '500', fontSize: 16 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: R.sm, borderWidth: 1, borderColor: C.line2, backgroundColor: C.card, justifyContent: 'center' },
  chipText: { fontWeight: '500', color: C.ink },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: R.tag, alignSelf: 'flex-start' },
  err: { backgroundColor: C.critBg, padding: 12, borderRadius: R.md },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.lineCtl, borderRadius: R.md, paddingHorizontal: 12, fontSize: 16, backgroundColor: C.card, color: C.ink },
  label: { fontWeight: '500', fontSize: 14, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  screen: { flex: 1, backgroundColor: C.bg },
  surface: { backgroundColor: C.card, borderRadius: R.md, borderWidth: 1, borderColor: C.line },
});

/** Shared styles. Rebuilt in place whenever the mood changes. */
export const s = { ...makeStyles() };
onPalette(() => Object.assign(s, makeStyles()));
