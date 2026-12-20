import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Svg, { Path } from 'react-native-svg';
import { getData, getFull, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AlertRow, Badge, Button, Card, ErrorText, H1, H2, Loading, MoodSwitch, Muted, Rise, Shelf, s } from '../components/ui';
import { C, METHOD, R, pkr, rs, time, today } from '../theme';

export default function HomeScreen({ navigation }) {
  const { user, logout, can } = useAuth();
  const [d, setD] = useState(null);
  const [sales, setSales] = useState([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setError('');
      const [summary, recent, notes] = await Promise.all([
        can('dashboard:read') ? getData('/dashboard/summary') : null,
        can('sale:read') ? getData('/sales', { channel: 'shop', limit: 5 }) : [],
        getFull('/notifications'),
      ]);
      setD(summary); setSales(recent); setUnread(notes.meta?.unread || 0);
    } catch (e) { setError(errorMessage(e)); }
  }, [can]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };
  const shop = user.locations?.[0]?.name;
  const change = d?.salesToday.changePct;

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.muted} />}>
        <View style={s.row}>
          <Pressable onPress={() => logout()} accessibilityRole="button" accessibilityLabel="Sign out" style={{ width: 44, height: 44, borderRadius: R.md, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.ink, fontWeight: '500' }}>{user.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: '500', color: C.ink }}>{user.name}</Text>
            <Muted>{user.roleName}{shop ? ` · ${shop}` : ''}</Muted>
          </View>
          <MoodSwitch compact />
          <Pressable onPress={() => navigation.navigate('Notifications')} accessibilityRole="button" accessibilityLabel={`Notifications, ${unread} unread`} style={{ width: 44, height: 44, borderRadius: R.md, backgroundColor: C.card, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none"><Path d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15.5 6 9M10.3 20.5a1.9 1.9 0 0 0 3.4 0" stroke={C.ink} strokeWidth="1.5" strokeLinejoin="round" /></Svg>
            {unread > 0 && <View style={{ position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.onAccent, fontSize: 11, fontWeight: '500' }}>{unread > 99 ? '99+' : unread}</Text></View>}
          </Pressable>
        </View>
        <View style={{ gap: 4 }}>
          <H1>{today()}</H1>
          <Muted>Data as of {time(d?.asOf || new Date())} · pull to refresh</Muted>
        </View>
        <ErrorText>{error}</ErrorText>
        {!d && !error ? <Loading /> : d && (
          <Rise style={{ flexDirection: 'row', gap: 12 }}>
            <Card style={{ flex: 1.3, gap: 4 }}>
              <Muted style={{ color: C.ink2 }}>Sales today</Muted>
              <Text style={[s.num, { fontSize: 22 }]}>{pkr(d.salesToday.total)}</Text>
              {change !== null && <Text style={{ color: change >= 0 ? C.ok : C.crit, fontWeight: '500', fontSize: 13 }}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% vs yesterday</Text>}
            </Card>
            <Card style={{ flex: 1, gap: 4 }}>
              <Muted style={{ color: C.ink2 }}>Items sold</Muted>
              <Text style={[s.num, { fontSize: 22 }]}>{d.salesToday.items} pcs</Text>
              <Muted>{d.salesToday.count} sales</Muted>
            </Card>
          </Rise>
        )}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {can('sale:create') && <Button title="New sale" variant="accent" style={{ flex: 1 }} onPress={() => navigation.navigate('Sell')} />}
          {can('stock:read') && <Button title={can('transfer:request') ? 'Request stock' : 'Check stock'} variant="ghost" style={{ flex: 1 }} onPress={() => navigation.navigate('Stock', { filter: 'attention' })} />}
        </View>
        {d?.stock?.byLocation?.length > 0 && (
          <Rise delay={80}>
            <Card>
              <View style={s.row}><H2 style={{ flex: 1 }}>Stock on hand</H2><Text style={[s.num, { color: C.ink2 }]}>{d.stock.units.toLocaleString()} units</Text></View>
              <Shelf stacks={d.stock.byLocation.map((l) => ({ key: l._id, label: l.name.replace(' shop', ''), units: l.units }))} />
            </Card>
          </Rise>
        )}
        {d && (
          <Rise delay={140}>
            <Card>
              <View style={s.row}><H2 style={{ flex: 1 }}>Needs attention</H2><Pressable onPress={() => navigation.navigate('Stock', { filter: 'attention' })} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: C.accentInk, fontWeight: '500' }}>See all</Text></Pressable></View>
              {d.alerts.length === 0 && <Muted>Nothing needs attention</Muted>}
              {d.alerts.slice(0, 4).map((a) => <AlertRow key={a._id} severity={a.severity} title={a.title} message={a.message} />)}
            </Card>
          </Rise>
        )}
        {sales.length > 0 && (
          <Card>
            <H2>Recent sales</H2>
            {sales.map((x, i) => (
              <View key={x._id} style={[s.row, { paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }]}>
                <View style={{ flex: 1 }}><Text style={s.strong}>{x.number} · {x.itemCount} item{x.itemCount === 1 ? '' : 's'}</Text><Muted>{x.methods.map((m) => METHOD[m]).join(', ')} · {x.createdBy} · {time(x.createdAt)}</Muted></View>
                {x.status === 'cancelled' ? <Badge>↺ Cancelled</Badge> : <Text style={s.num}>PKR {rs(x.total)}</Text>}
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
