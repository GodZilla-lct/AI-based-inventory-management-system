import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { getData, errorMessage } from '../api/client';
import { ErrorText, Loading, Muted, s } from '../components/ui';
import { METHOD, rs, day, time } from '../theme';

export default function ReceiptsScreen({ navigation }) {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try { setError(''); setItems(await getData('/receipts', { limit: 40, q: q || undefined })); } catch (e) { setError(errorMessage(e)); }
  }, [q]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={{ padding: 16, gap: 10 }}>
        <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: '700' }}>Receipts</Text>
        <TextInput style={s.input} placeholder="R-00921 or S-10477" autoCapitalize="characters" value={q} onChangeText={setQ} onSubmitEditing={load} accessibilityLabel="Find a receipt" returnKeyType="search" />
        <ErrorText>{error}</ErrorText>
      </View>
      {!items ? <Loading /> : (
        <FlatList data={items} keyExtractor={(r) => r._id} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 30 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Muted>No receipts found.</Muted>}
          renderItem={({ item: r }) => (
            <Pressable onPress={() => navigation.navigate('Receipt', { number: r.number })} accessibilityRole="button" style={[s.row, { backgroundColor: '#fff', padding: 14, borderRadius: 16, minHeight: 60 }]}>
              <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{r.number}{r.type === 'credit_note' ? ' · credit note' : ''}</Text><Muted>{r.saleNumber} · {METHOD[r.method]} · {new Date(r.issuedAt).toDateString() === new Date().toDateString() ? time(r.issuedAt) : day(r.issuedAt)}</Muted></View>
              <Text style={{ fontWeight: '700' }}>{r.type === 'credit_note' ? '−' : ''}{rs(r.amount)}</Text>
            </Pressable>
          )} />
      )}
    </SafeAreaView>
  );
}
