import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, Share, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getData, errorMessage } from '../api/client';
import { Button, ErrorText, Loading, Muted, s } from '../components/ui';
import StockSenseSeal from '../components/StockSenseSeal';
import { C, EASE, METHOD, R, WEB_URL, rs } from '../theme';

const ease = Easing.bezier(...EASE);
const Dashed = () => <View style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.line2 }} />;

export default function ReceiptScreen({ route, navigation }) {
  const { number, fresh } = route.params;
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const insets = useSafeAreaInsets();
  const feed = useRef(new Animated.Value(0)).current;
  const stamp = useRef(new Animated.Value(0)).current;
  useEffect(() => { getData(`/receipts/${number}`).then(setR).catch((e) => setError(errorMessage(e))); }, [number]);
  // The slip feeds out of the printer in 3D, then the StockSense seal lands.
  useEffect(() => {
    if (!r) return;
    Animated.sequence([
      Animated.timing(feed, { toValue: 1, duration: 800, easing: ease, useNativeDriver: true }),
      Animated.timing(stamp, { toValue: 1, duration: 420, easing: ease, useNativeDriver: true }),
    ]).start();
  }, [r, feed, stamp]);
  if (error) return <View style={[s.screen, { padding: 16 }]}><ErrorText>{error}</ErrorText></View>;
  if (!r) return <View style={s.screen}><Loading /></View>;
  const credit = r.type === 'credit_note';
  const url = `${WEB_URL}/verify/${r.number}`;
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, paddingBottom: 16 + insets.bottom, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right, gap: 16 }}>
      {fresh && (
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '500', color: C.ink }}><Text style={{ color: C.ok }}>● </Text>Payment received</Text>
          <Muted>Stock updated · sale {r.saleNumber}</Muted>
        </View>
      )}
      <Animated.View style={[s.card, { borderRadius: R.lg, borderTopLeftRadius: 4, borderTopRightRadius: 4, opacity: feed.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
        transform: [{ perspective: 1000 }, { translateY: feed.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }, { rotateX: feed.interpolate({ inputRange: [0, 1], outputRange: ['-70deg', '0deg'] }) }] }]}>
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 18, fontWeight: '600', color: C.ink }}>StockSense</Text>
          <Muted>{r.locationName} · {credit ? 'Credit note' : 'Sales receipt'}</Muted>
        </View>
        <View style={s.row}><Text style={[s.num, { fontSize: 16, flex: 1 }]}>{r.number}</Text><Muted>{new Date(r.issuedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}</Muted></View>
        <Muted>Served by {r.issuedByName}{credit ? ` · credit note for ${r.originalReceiptNumber}` : ''}</Muted>
        <Dashed />
        {r.items.map((i) => <View key={i.sku} style={s.row}><Text style={[s.text, { flex: 1 }]}>{i.name} <Text style={{ color: C.muted }}>× {i.quantity}</Text></Text><Text style={s.num}>{rs(i.lineTotal)}</Text></View>)}
        <Dashed />
        <View style={s.row}><Text style={[s.text, { flex: 1, fontSize: 16 }]}>Total (PKR)</Text><Text style={[s.num, { fontSize: 20 }]}>{credit ? '−' : ''}{rs(r.amount)}</Text></View>
        <Muted>{credit ? 'Refunded' : 'Paid'} by {METHOD[r.method]}{r.tendered ? ` · ${rs(r.tendered)} · change ${rs(r.change)}` : ''}</Muted>
        {!credit && r.balanceAfter > 0 && <Muted>Balance still due: PKR {rs(r.balanceAfter)}</Muted>}
        <View style={{ backgroundColor: C.raised, borderRadius: R.md, padding: 12, gap: 8 }}>
          <View style={[s.row, { justifyContent: 'space-around', gap: 12 }]}>
            <View accessible accessibilityRole="image" accessibilityLabel="QR code. Scanning it opens the page that checks this receipt is genuine." style={{ backgroundColor: '#FFFFFF', padding: 6, borderRadius: R.sm }}><QRCode value={url} size={88} /></View>
            {/* The seal lands like a rubber stamp once the slip has fed out. */}
            <Animated.View style={{ opacity: stamp,
              transform: [{ rotate: stamp.interpolate({ inputRange: [0, 1], outputRange: ['-21deg', '-9deg'] }) }, { scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [1.5, 1] }) }] }}>
              <StockSenseSeal seal={r.seal} size={116} paper={C.raised} />
            </Animated.View>
          </View>
          <Muted>Scan to check this receipt is genuine and unchanged. The page shows this same seal.</Muted>
          <Text style={[s.strong, { fontSize: 13 }]}>Fingerprint {r.verifyCode}</Text>
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Button title="Share" variant="ghost" style={{ flex: 1 }} onPress={() => Share.share({ message: `StockSense ${credit ? 'credit note' : 'receipt'} ${r.number}: PKR ${rs(r.amount)} (${METHOD[r.method]}). Check it: ${url}` })} />
        {fresh && <Button title="Start next sale" variant="accent" style={{ flex: 1.4 }} onPress={() => navigation.navigate('Tabs', { screen: 'Sell' })} />}
      </View>
      <Muted style={{ textAlign: 'center' }}>Receipts cannot be edited. Refunds create a separate credit note. The StockSense seal is a tamper-evident digital seal, not a government-registered stamp or an FBR e-invoice.</Muted>
    </ScrollView>
  );
}
