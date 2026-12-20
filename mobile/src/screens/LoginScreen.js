import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, Platform, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../api/client';
import { Button, ErrorText, MoodSwitch, Shelf, s } from '../components/ui';
import { C, R, WEB_URL } from '../theme';

// Tracks whether the on-screen keyboard is open, so the header can shrink out of the way.
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, () => setOpen(true));
    const b = Keyboard.addListener(hideEvt, () => setOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return open;
}

/** Flat mark: three folded garments, one solid colour. */
const Logo = ({ size = 28 }) => (
  <Svg width={size} height={size} viewBox="0 0 28 28">
    <Rect x="5" y="18" width="18" height="5" rx="1.5" fill={C.accent} />
    <Rect x="3" y="11.5" width="18" height="5" rx="1.5" fill={C.accent} opacity={0.72} />
    <Rect x="6" y="5" width="18" height="5" rx="1.5" fill={C.accent} opacity={0.46} />
  </Svg>
);
// Decorative shelf for the sign-in screen, no data behind it.
const ART = [{ label: 'a', units: 9 }, { label: 'b', units: 14 }, { label: 'c', units: 6 }, { label: 'd', units: 11 }];

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef(null);
  const passwordRef = useRef(null);
  const keyboardOpen = useKeyboardOpen();
  const { width, height } = useWindowDimensions();

  // Small phones and landscape get a compact header; tablets get a centred card.
  const compact = height < 700 || keyboardOpen;
  const landscape = width > height;
  const pad = width < 360 ? 12 : 20;
  const cardWidth = Math.min(width - pad * 2, 440);

  useEffect(() => {
    if (keyboardOpen) requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  }, [keyboardOpen]);

  const submit = async () => {
    if (!email || !password) { setError('Enter your work email and password.'); return; }
    Keyboard.dismiss();
    setBusy(true); setError('');
    try { await login(email.trim(), password); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  const hideHero = keyboardOpen && (landscape || height < 640);

  return (
    <SafeAreaView style={[s.screen, { backgroundColor: C.raised }]} edges={['top', 'bottom', 'left', 'right']}>
      {/* Expo Go on Android draws edge-to-edge, so the window no longer resizes for the keyboard:
          'padding' is needed on both platforms to lift the form above it. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ flexGrow: 1, padding: pad, gap: compact ? 16 : 24, alignItems: 'center' }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <View style={[s.row, { width: cardWidth, paddingTop: 8 }]}>
            <Logo />
            <Text style={{ flex: 1, color: C.ink, fontSize: 17, fontWeight: '600' }}>StockSense</Text>
            <MoodSwitch />
          </View>
          {!hideHero && (
            <View style={{ width: cardWidth, gap: compact ? 12 : 20 }}>
              {!compact && <Shelf stacks={ART} legend={false} maxFolds={14} height={130} foldW={48} foldH={9} depth={30} />}
              <Text style={{ color: C.ink, fontSize: compact ? 22 : 28, fontWeight: '500', letterSpacing: -0.3, lineHeight: compact ? 28 : 34 }}>Sales, stock and alerts for your shop, in your pocket</Text>
            </View>
          )}
          <View style={{ width: cardWidth, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: pad, gap: 16, marginTop: 'auto' }}>
            <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '500', color: C.ink }}>Sign in</Text>
            <View style={{ gap: 8 }}>
              <Text style={s.label} nativeID="emailLabel">Work email</Text>
              <TextInput
                accessibilityLabelledBy="emailLabel" style={s.input} value={email} onChangeText={setEmail} placeholderTextColor={C.muted}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="username"
                returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </View>
            <View style={{ gap: 8 }}>
              <Text style={s.label} nativeID="pwLabel">Password</Text>
              <TextInput
                ref={passwordRef} accessibilityLabelledBy="pwLabel" style={s.input} value={password} onChangeText={setPassword}
                secureTextEntry autoComplete="password" textContentType="password" returnKeyType="go" onSubmitEditing={submit}
              />
            </View>
            <ErrorText>{error}</ErrorText>
            <Button title="Sign in" variant="accent" onPress={submit} loading={busy} />
            {!keyboardOpen && (
              <>
                <Text style={s.muted}>Forgot your password? Ask your admin to reset it.</Text>
                <Text style={[s.muted, { fontSize: 12 }]}>Demo: gulberg.manager@stocksense.test · Password@123</Text>
                <View style={[s.row, { gap: 16, flexWrap: 'wrap' }]}>
                  {[['Privacy policy', '/privacy'], ['Terms of use', '/terms']].map(([label, path]) => (
                    <Text key={path} accessibilityRole="link" onPress={() => Linking.openURL(`${WEB_URL}${path}`).catch(() => {})}
                      style={{ color: C.ink2, textDecorationLine: 'underline', paddingVertical: 12, fontSize: 13 }}>{label}</Text>
                  ))}
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
