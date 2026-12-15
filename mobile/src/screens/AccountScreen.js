import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { getData, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, Card, ErrorText, H2, Loading, Muted, s } from '../components/ui';
import { C, METHOD, day, pkr, rs } from '../theme';

const STEPS = ['confirmed', 'packed', 'dispatched', 'delivered'];
const PAY = { paid: ['ok', '● Paid'], partial: ['accent', '◐ Partly paid'], unpaid: ['info', '◆ On credit'], refunded: ['neutral', '↺ Refunded'], partially_refunded: ['neutral', '↺ Part refunded'] };

// Retailer self-service: only this retailer's own orders and payments.
export default function AccountScreen({ navigation }) {
  const { logout } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { try { setError(''); setD(await getData('/account')); } catch (e) { setError(errorMessage(e)); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (!d) return <SafeAreaView style={s.screen}>{error ? <View style={{ padding: 16 }}><ErrorText>{error}</ErrorText></View> : <Loading />}</SafeAreaView>;
  const r = d.retailer;
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={s.row}>
          <Pressable onPress={logout} accessibilityRole="button" accessibilityLabel="Sign out" style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '700' }}>{r.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</Text></Pressable>
          <View style={{ flex: 1 }}><Text style={{ fontSize: 20, fontWeight: '700' }}>{r.name}</Text><Muted>Retailer · {r.city}</Muted></View>
        </View>
        <Card dark>
          <Text style={{ color: '#D4D4D0' }}>Balance due</Text>
          <Text style={{ color: '#fff', fontSize: 30, fontWeight: '700' }}>{pkr(r.balance)}</Text>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: '#3D3D3A', overflow: 'hidden' }}><View style={{ width: `${Math.min(100, (r.balance / r.creditLimit) * 100)}%`, height: 8, backgroundColor: C.accent }} /></View>
          <Text style={{ color: '#BDBDB8' }}>Credit used {rs(r.balance)} · limit {rs(r.creditLimit)}</Text>
          <Text style={{ color: '#fff' }}>{d.nextDue ? `Next due: ${day(d.nextDue.date)} · ${r.creditTermsDays}-day terms` : 'Nothing due right now'}</Text>
        </Card>
        <Card>
          <H2>My orders</H2>
          <Muted>Data as of {new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}</Muted>
          {d.orders.map((o) => {
            const step = STEPS.indexOf(o.dispatchStatus);
            const p = o.status === 'cancelled' ? PAY.refunded : PAY[o.paymentStatus];
            return (
              <View key={o._id} style={{ gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={s.row}><Text style={{ fontWeight: '700', flex: 1 }}>{o.number} · {o.itemCount} pcs</Text><Badge tone={p[0]}>{p[1]}</Badge></View>
                {o.status !== 'cancelled' ? (
                  <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Status: ${o.dispatchStatus}`}>
                    {STEPS.map((st, i) => <View key={st} style={{ flex: 1, gap: 2 }}><View style={{ height: 6, borderRadius: 3, backgroundColor: i <= step ? C.ink : C.line2 }} /><Text style={{ fontSize: 11, fontWeight: i === step ? '700' : '400' }}>{st[0].toUpperCase() + st.slice(1)}</Text></View>)}
                  </View>
                ) : <Muted>Returned · credit note issued</Muted>}
                <Muted>PKR {rs(o.total)} · paid {rs(o.amountPaid)} · {day(o.createdAt)}</Muted>
              </View>
            );
          })}
        </Card>
        <Card>
          <H2>Payments and receipts</H2>
          {d.payments.map((p) => (
            <Pressable key={p._id} disabled={!p.receiptNumber} onPress={() => navigation.navigate('Receipt', { number: p.receiptNumber })} accessibilityRole="button" style={[s.row, { minHeight: 52 }]}>
              <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{p.receiptNumber || 'Pending'} · {METHOD[p.method]}</Text><Muted>{day(p.createdAt)} · {p.status === 'completed' ? 'verified' : p.status}</Muted></View>
              <Text style={{ fontWeight: '700' }}>{rs(p.amount)}</Text>
            </Pressable>
          ))}
          <Muted>You see only your own orders and payments. Orders are placed through the brand's sales team.</Muted>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
