import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getFull, post, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Badge, Button, Chip, ErrorText, Loading, Muted, s } from '../components/ui';
import { C, R, time } from '../theme';

export default function StockScreen({ route }) {
  const { user, can } = useAuth();
  const myLoc = user.locations?.[0]?._id;
  const [filter, setFilter] = useState(route.params?.filter || '');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { if (route.params?.filter) setFilter(route.params.filter); }, [route.params?.filter]);
  const load = useCallback(async () => {
    try { setError(''); setData(await getFull('/stock', { status: filter || undefined, q: q || undefined, locationId: myLoc, limit: 50 })); } catch (e) { setError(errorMessage(e)); }
  }, [filter, q, myLoc]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const locs = data?.meta?.locations || [];
  const counts = data?.meta?.counts;
  const request = async (row, from) => {
    try {
      const t = await post('/stock/transfers', { variantId: row.variantId, fromLocationId: from._id, toLocationId: myLoc, quantity: Math.max(row.minStock * 2 - row.quantities[myLoc], 1) });
      Alert.alert('Request sent', `${t.number}: ${t.quantity} from ${from.name}. The inventory team has been notified.`);
    } catch (e) { Alert.alert('Could not request', errorMessage(e)); }
  };
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={{ padding: 16, gap: 12 }}>
        <Text accessibilityRole="header" style={{ color: C.ink, fontSize: 26, fontWeight: '500' }}>Stock</Text>
        <Muted>{user.locations?.[0]?.name || 'All locations'} · {time(new Date())}</Muted>
        <TextInput style={s.input} placeholder="Product, SKU or colour" placeholderTextColor={C.muted} value={q} onChangeText={setQ} accessibilityLabel="Search stock" />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip label="All" selected={!filter} onPress={() => setFilter('')} />
          <Chip label={`▲ Low ${counts ? counts.low : ''}`} selected={filter === 'low'} onPress={() => setFilter('low')} />
          <Chip label={`■ Out ${counts ? counts.out : ''}`} selected={filter === 'out'} onPress={() => setFilter('out')} />
        </View>
        <ErrorText>{error}</ErrorText>
      </View>
      {!data ? <Loading /> : (
        <FlatList
          data={data.data} keyExtractor={(r) => r.variantId} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 8 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Muted>No items match</Muted>}
          renderItem={({ item: r }) => {
            const here = myLoc ? r.quantities[myLoc] : r.total;
            const isOpen = open === r.variantId;
            const others = locs.filter((l) => l._id !== myLoc);
            const best = others.slice().sort((a, b) => r.quantities[b._id] - r.quantities[a._id])[0];
            return (
              <Pressable onPress={() => setOpen(isOpen ? null : r.variantId)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={[s.surface, { borderRadius: R.lg, padding: 12, gap: 8 }]}>
                <View style={s.row}>
                  <View style={{ flex: 1 }}><Text style={{ color: C.ink, fontWeight: '500' }}>{r.label}</Text><Muted>{isOpen ? `${r.sku} · min ${r.minStock}` : others.map((l) => `${l.name.replace(' shop', '')} ${r.quantities[l._id]}`).join(' · ')}</Muted></View>
                  <Badge tone={r.state === 'out' ? 'crit' : r.state === 'low' ? 'warn' : 'ok'}>{r.state === 'out' ? '■' : r.state === 'low' ? '▲' : '●'} {here}</Badge>
                </View>
                {isOpen && (
                  <>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {locs.map((l) => <View key={l._id} style={{ flex: 1, backgroundColor: C.raised, borderRadius: R.sm, padding: 8 }}><Muted>{l._id === myLoc ? 'This shop' : l.name.replace(' shop', '')}</Muted><Text style={{ color: C.ink, fontSize: 18, fontWeight: '500' }}>{r.quantities[l._id]}</Text></View>)}
                    </View>
                    {myLoc && can('transfer:request') && best && r.quantities[best._id] > 0 && <Button title={`Request transfer from ${best.name.replace(' shop', '')}`} variant="ghost" onPress={() => request(r, best)} />}
                  </>
                )}
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
