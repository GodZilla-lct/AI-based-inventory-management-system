import { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { getData, errorMessage } from '../api/client';
import { Button, Card, ErrorText, Loading, Muted, s } from '../components/ui';
import { C, METHOD, rs } from '../theme';

const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || 'http://localhost:5173';

export default function ReceiptScreen({ route, navigation }) {
  const insets = useSafeAreaInsets(); // keep the last item above Android's navigation bar
  const { number, fresh } = route.params;
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { getData(`/receipts/${number}`).then(setR).catch((e) => setError(errorMessage(e))); }, [number]);
  if (error) return <View style={{ padding: 16 }}><ErrorText>{error}</ErrorText></View>;
  if (!r) return <Loading />;
  const credit = r.type === 'credit_note';
  const url = `${WEB_URL}/verify/${r.number}`;
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 16 + insets.bottom }}>
      {fresh && (
        <View style={{ alignItems: 'center', gap: 4 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.okDot, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 28 }}>✓</Text></View>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '700' }}>Payment received</Text>
          <Muted>Stock updated · sale {r.saleNumber}</Muted>
        </View>
      )}
      <Card>
        <View style={s.row}><Text style={{ fontSize: 18, fontWeight: '700', flex: 1 }}>{r.number}</Text><Muted>{new Date(r.issuedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}</Muted></View>
        <Muted>{r.locationName} · served by {r.issuedByName}{credit ? ` · credit note for ${r.originalReceiptNumber}` : ''}</Muted>
        <View style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.line2 }} />
        {r.items.map((i) => <View key={i.sku} style={s.row}><Text style={{ flex: 1 }}>{i.name} × {i.quantity}</Text><Text>{rs(i.lineTotal)}</Text></View>)}
        <View style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.line2 }} />
        <View style={s.row}><Text style={{ flex: 1, fontSize: 16 }}>Total (PKR)</Text><Text style={{ fontSize: 20, fontWeight: '700' }}>{credit ? '−' : ''}{rs(r.amount)}</Text></View>
        <Muted>{credit ? 'Refunded' : 'Paid'} by {METHOD[r.method]}{r.tendered ? ` · ${rs(r.tendered)} · change ${rs(r.change)}` : ''}</Muted>
        {!credit && r.balanceAfter > 0 && <Muted>Balance still due: PKR {rs(r.balanceAfter)}</Muted>}
        <View style={[s.row, { backgroundColor: C.soft, borderRadius: 14, padding: 12, gap: 14 }]}>
          <QRCode value={url} size={96} />
          <View style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>Digitally stamped</Text><Muted>Scan to check this receipt is genuine and unchanged.</Muted><Text style={{ fontWeight: '700', marginTop: 4 }}>Code: {r.verifyCode}</Text></View>
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Share" variant="ghost" style={{ flex: 1 }} onPress={() => Share.share({ message: `StockSense ${credit ? 'credit note' : 'receipt'} ${r.number}: PKR ${rs(r.amount)} (${METHOD[r.method]}). Check it: ${url}` })} />
        {fresh && <Button title="Start next sale" variant="accent" style={{ flex: 1.4 }} onPress={() => navigation.navigate('Tabs', { screen: 'Sell' })} />}
      </View>
      <Muted style={{ textAlign: 'center' }}>Receipts cannot be edited. Refunds create a separate credit note.</Muted>
    </ScrollView>
  );
}
