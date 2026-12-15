import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, R } from '../theme';

export const Card = ({ style, children, dark }) => <View style={[s.card, dark && { backgroundColor: C.ink }, style]}>{children}</View>;
export const H1 = ({ children, style }) => <Text accessibilityRole="header" style={[s.h1, style]}>{children}</Text>;
export const H2 = ({ children, style }) => <Text accessibilityRole="header" style={[s.h2, style]}>{children}</Text>;
export const Muted = ({ children, style }) => <Text style={[s.muted, style]}>{children}</Text>;

export function Button({ title, onPress, variant = 'dark', disabled, loading, style, accessibilityLabel }) {
  const v = { dark: [C.ink, '#fff'], accent: [C.accent, C.ink], ghost: [C.card, C.ink] }[variant];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || title} accessibilityState={{ disabled: Boolean(disabled || loading) }} disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: v[0], opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, variant === 'ghost' && { borderWidth: 1, borderColor: '#CFCFCB' }, style]}>
      {loading ? <ActivityIndicator color={v[1]} /> : <Text style={[s.btnText, { color: v[1] }]}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, tone }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[s.chip, selected && { backgroundColor: C.ink, borderColor: C.ink }, tone === 'warn' && !selected && { borderColor: C.warn }]}>
      <Text style={[s.chipText, selected && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const TONES = { ok: [C.okBg, C.ok], warn: [C.warnBg, C.warn], crit: [C.critBg, C.crit], info: [C.infoBg, C.info], neutral: [C.soft, C.ink2], accent: ['#FFE6DB', C.accentInk] };
export const Badge = ({ tone = 'neutral', children }) => <View style={[s.badge, { backgroundColor: TONES[tone][0] }]}><Text style={{ color: TONES[tone][1], fontWeight: '700', fontSize: 12 }}>{children}</Text></View>;
export const Loading = () => <View style={{ padding: 30 }}><ActivityIndicator color={C.ink} /></View>;
export const ErrorText = ({ children }) => (children ? <View style={s.err} accessibilityLiveRegion="polite"><Text style={{ color: C.crit, fontWeight: '500' }}>{children}</Text></View> : null);

export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 16, gap: 10 },
  h1: { fontSize: 26, fontWeight: '700', color: C.ink, letterSpacing: -0.3 },
  h2: { fontSize: 18, fontWeight: '700', color: C.ink },
  muted: { color: C.muted, fontSize: 13 },
  btn: { minHeight: 52, borderRadius: R.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontWeight: '700', fontSize: 16 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: C.line2, backgroundColor: C.card, justifyContent: 'center' },
  chipText: { fontWeight: '600', color: C.ink },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  err: { backgroundColor: C.critBg, padding: 12, borderRadius: R.md },
  input: { minHeight: 52, borderWidth: 1, borderColor: C.line2, borderRadius: R.sm, paddingHorizontal: 14, fontSize: 16, backgroundColor: '#fff', color: C.ink },
  label: { fontWeight: '600', fontSize: 14, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  screen: { flex: 1, backgroundColor: C.bg },
});
