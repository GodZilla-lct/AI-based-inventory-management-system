import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Svg, { Path } from 'react-native-svg';
import { getData, getFull, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, Button, Card, ErrorText, H2, Loading, Muted, s } from '../components/ui';
import { C, METHOD, pkr, rs, time } from '../theme';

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

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={s.row}>
          <Pressable onPress={() => logout()} accessibilityRole="button" accessibilityLabel="Sign out" style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>{user.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '700' }}>Hi, {user.name.split(' ')[0]}</Text>
            <Muted>{user.roleName}{shop ? ` · ${shop}` : ''}</Muted>
          </View>
          <Pressable onPress={() => navigation.navigate('Notifications')} accessibilityRole="button" accessibilityLabel={`Notifications, ${unread} unread`} style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" stroke={C.ink} strokeWidth="2" /></Svg>
            {unread > 0 && <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: '#C43C00', borderRadius: 999, paddingHorizontal: 5 }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{unread > 99 ? '99+' : unread}</Text></View>}
          </Pressable>
        </View>
        <Muted>Data as of {time(d?.asOf || new Date())} · pull to refresh</Muted>
        <ErrorText>{error}</ErrorText>
        {!d && !error ? <Loading /> : d && (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Card dark style={{ flex: 1.3 }}>
              <Text style={{ color: '#D4D4D0' }}>Sales today</Text>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: '700' }}>{pkr(d.salesToday.total)}</Text>
              {d.salesToday.changePct !== null && <Text style={{ color: d.salesToday.changePct >= 0 ? '#7BD88F' : '#FF9C8A', fontWeight: '600' }}>{d.salesToday.changePct >= 0 ? '▲' : '▼'} {Math.abs(d.salesToday.changePct)}% vs yesterday</Text>}
            </Card>
            <Card style={{ flex: 1, backgroundColor: C.accent }}>
              <Text style={{ fontWeight: '600' }}>Items sold</Text>
              <Text style={{ fontSize: 24, fontWeight: '700' }}>{d.salesToday.items} pcs</Text>
              <Text>{d.salesToday.count} sales</Text>
            </Card>
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {can('sale:create') && <Button title="New sale" variant="dark" style={{ flex: 1 }} onPress={() => navigation.navigate('Sell')} />}
          {can('stock:read') && <Button title={can('transfer:request') ? 'Request stock' : 'Check stock'} variant="ghost" style={{ flex: 1 }} onPress={() => navigation.navigate('Stock', { filter: 'attention' })} />}
        </View>
        {d && (
          <Card>
            <View style={s.row}><H2 style={{ flex: 1 }}>Needs attention</H2><Pressable onPress={() => navigation.navigate('Stock', { filter: 'attention' })} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: C.accentInk, fontWeight: '600' }}>See all</Text></Pressable></View>
            {d.alerts.length === 0 && <Muted>Nothing needs attention.</Muted>}
            {d.alerts.slice(0, 4).map((a) => (
              <View key={a._id} style={[s.row, { padding: 12, borderRadius: 14, backgroundColor: a.severity === 'critical' ? C.critBg : a.severity === 'warning' ? '#FFF7EA' : C.infoBg }]}>
                <Text style={{ fontWeight: '700', color: a.severity === 'critical' ? C.crit : a.severity === 'warning' ? C.warn : C.info }}>{a.severity === 'critical' ? '■' : a.severity === 'warning' ? '▲' : '◆'}</Text>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{a.title}</Text><Muted>{a.message}</Muted></View>
              </View>
            ))}
          </Card>
        )}
        {sales.length > 0 && (
          <Card>
            <H2>Recent sales</H2>
            {sales.map((x) => (
              <View key={x._id} style={[s.row, { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }]}>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{x.number} · {x.itemCount} item{x.itemCount === 1 ? '' : 's'}</Text><Muted>{x.methods.map((m) => METHOD[m]).join(', ')} · {x.createdBy} · {time(x.createdAt)}</Muted></View>
                {x.status === 'cancelled' ? <Badge>Cancelled</Badge> : <Text style={{ fontWeight: '700' }}>PKR {rs(x.total)}</Text>}
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
