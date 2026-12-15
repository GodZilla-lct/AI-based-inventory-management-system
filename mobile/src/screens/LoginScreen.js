import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../api/client';
import { Button, ErrorText, s } from '../components/ui';
import { C } from '../theme';

// Expo SDK 54+ draws Android apps edge-to-edge, so the window no longer shrinks for the keyboard.
// "padding" makes room on both Android and iOS; the form also scrolls itself into view.
export default function LoginScreen() {
  const { login } = useAuth();
  const { height, width } = useWindowDimensions();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const scroll = useRef(null);
  const pwRef = useRef(null);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => { setKeyboardOpen(true); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const compact = keyboardOpen || height < 700; // small phones, or while typing: shrink the brand header
  const submit = async () => {
    if (!email || !password) { setError('Enter your work email and password.'); return; }
    Keyboard.dismiss();
    setBusy(true); setError('');
    try { await login(email.trim(), password); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={[s.screen, { backgroundColor: C.ink }]} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={{ flexGrow: 1, padding: width < 360 ? 14 : 20, gap: compact ? 12 : 20, justifyContent: 'space-between' }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={{ paddingTop: compact ? 8 : 30, gap: compact ? 6 : 12, flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : 'flex-start' }}>
            <View style={{ width: compact ? 40 : 56, height: compact ? 40 : 56, borderRadius: compact ? 12 : 16, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Svg width={compact ? 20 : 28} height={compact ? 20 : 28} viewBox="0 0 24 24" fill="none"><Path d="M20.4 7.2 12 3 3.6 7.2v9.6L12 21l8.4-4.2zM3.6 7.2 12 11.4l8.4-4.2M12 11.4V21" stroke={C.ink} strokeWidth="2.2" strokeLinejoin="round" /></Svg>
            </View>
            <Text style={{ color: '#fff', fontSize: compact ? 22 : 30, fontWeight: '700', marginLeft: compact ? 8 : 0 }}>StockSense</Text>
            {!compact && <Text style={{ color: '#D4D4D0', fontSize: 16 }}>Sales, stock and alerts for your shop, in your pocket.</Text>}
          </View>
          <View style={{ backgroundColor: '#fff', borderRadius: 24, padding: width < 360 ? 16 : 20, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' }}>
            <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '700' }}>Sign in to StockSense</Text>
            <View style={{ gap: 6 }}>
              <Text style={s.label} nativeID="emailLabel">Work email</Text>
              <TextInput accessibilityLabelledBy="emailLabel" accessibilityLabel="Work email" style={s.input} value={email} onChangeText={setEmail}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="username"
                returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => pwRef.current?.focus()} />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={s.label} nativeID="pwLabel">Password</Text>
              <TextInput ref={pwRef} accessibilityLabelledBy="pwLabel" accessibilityLabel="Password" style={s.input} value={password} onChangeText={setPassword}
                secureTextEntry autoComplete="password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
            </View>
            <ErrorText>{error}</ErrorText>
            <Button title="Sign in" variant="accent" onPress={submit} loading={busy} />
            {!keyboardOpen && <Text style={s.muted}>Forgot your password? Ask your admin to reset it.</Text>}
            {!keyboardOpen && <Text style={[s.muted, { fontSize: 12 }]}>Demo: gulberg.manager@stocksense.test · Password@123</Text>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
