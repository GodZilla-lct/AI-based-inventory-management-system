import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { getData, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, Card, ErrorText, H2, Loading, Muted, s } from '../components/ui';
import { C, METHOD, R, day, pkr, rs } from '../theme';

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
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={s.row}>
          <Pressable onPress={logout} accessibilityRole="button" accessibilityLabel="Sign out" style={{ width: 44, height: 44, borderRadius: R.md, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.ink, fontWeight: '500' }}>{r.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</Text></Pressable>
          <View style={{ flex: 1 }}><Text style={{ color: C.ink, fontSize: 20, fontWeight: '500' }}>{r.name}</Text><Muted>Retailer · {r.city}</Muted></View>
        </View>
        <Card>
          <Text style={{ color: C.ink2 }}>Balance due</Text>
          <Text style={[s.num, { fontSize: 28 }]}>{pkr(r.balance)}</Text>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: C.raised, overflow: 'hidden' }}><View style={{ width: `${Math.min(100, (r.balance / r.creditLimit) * 100)}%`, height: 8, backgroundColor: C.accent }} /></View>
          <Text style={{ color: C.muted }}>Credit used {rs(r.balance)} · limit {rs(r.creditLimit)}</Text>
          <Text style={{ color: C.ink }}>{d.nextDue ? `Next due: ${day(d.nextDue.date)} · ${r.creditTermsDays}-day terms` : 'Nothing due right now'}</Text>
        </Card>
        <Card>
          <H2>My orders</H2>
          <Muted>Data as of {new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}</Muted>
          {d.orders.map((o) => {
            const step = STEPS.indexOf(o.dispatchStatus);
            const p = o.status === 'cancelled' ? PAY.refunded : PAY[o.paymentStatus];
            return (
              <View key={o._id} style={{ gap: 8, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={s.row}><Text style={{ color: C.ink, fontWeight: '500', flex: 1 }}>{o.number} · {o.itemCount} pcs</Text><Badge tone={p[0]}>{p[1]}</Badge></View>
                {o.status !== 'cancelled' ? (
                  <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Status: ${o.dispatchStatus}`}>
                    {STEPS.map((st, i) => <View key={st} style={{ flex: 1, gap: 4 }}><View style={{ height: 4, borderRadius: 2, backgroundColor: i <= step ? C.ink : C.raised }} /><Text style={{ color: i === step ? C.ink : C.muted, fontSize: 11, fontWeight: i === step ? '500' : '400' }}>{st[0].toUpperCase() + st.slice(1)}</Text></View>)}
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
            <Pressable key={p._id} disabled={!(p.receiptNumber || p.creditNoteNumber)} onPress={() => navigation.navigate('Receipt', { number: p.receiptNumber || p.creditNoteNumber })} accessibilityRole="button" style={[s.row, { minHeight: 52 }]}>
              <View style={{ flex: 1 }}><Text style={{ color: C.ink, fontWeight: '500' }}>{p.kind === 'refund' ? `Refund ${p.creditNoteNumber || ''}` : (p.receiptNumber || (p.status === 'pending' ? 'Pending' : '—'))} · {METHOD[p.method]}</Text><Muted>{day(p.createdAt)} · {p.kind === 'refund' ? 'paid back to you' : p.status === 'completed' ? 'verified' : p.status}</Muted></View>
              <Text style={{ color: C.ink, fontWeight: '500' }}>{p.kind === 'refund' ? '−' : ''}{rs(p.amount)}</Text>
            </Pressable>
          ))}
          <Muted>You see only your own orders and payments. Orders are placed through the brand's sales team.</Muted>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
