import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, getData, errorMessage } from '../api/client';
import { Button, ErrorText, Loading, Muted, s } from '../components/ui';
import { C, day, time } from '../theme';

// In-app notifications (low stock, transfers, credit). Push via FCM comes later with a development build.
export default function NotificationsScreen() {
  const insets = useSafeAreaInsets(); // keep the last item above Android's navigation bar
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => { try { setItems(await getData('/notifications')); } catch (e) { setError(errorMessage(e)); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const readAll = async () => { await api.patch('/notifications/read-all'); load(); };
  if (!items) return error ? <View style={{ padding: 16 }}><ErrorText>{error}</ErrorText></View> : <Loading />;
  return (
    <FlatList style={s.screen} data={items} keyExtractor={(n) => n._id} contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 16 + insets.bottom }}
      ListHeaderComponent={items.length ? <Button title="Mark all read" variant="ghost" onPress={readAll} style={{ marginBottom: 6 }} /> : null}
      ListEmptyComponent={<Muted>Nothing new.</Muted>}
      renderItem={({ item: n }) => (
        <View style={[s.row, { padding: 14, borderRadius: 14, backgroundColor: n.severity === 'critical' ? C.critBg : n.severity === 'warning' ? '#FFF7EA' : C.infoBg, opacity: n.read ? 0.65 : 1 }]}>
          <Text style={{ fontWeight: '700', color: n.severity === 'critical' ? C.crit : n.severity === 'warning' ? C.warn : C.info }}>{n.severity === 'critical' ? '■' : n.severity === 'warning' ? '▲' : '◆'}</Text>
          <View style={{ flex: 1 }}><Text style={{ fontWeight: '600' }}>{n.title}</Text><Muted>{n.message} · {new Date(n.updatedAt).toDateString() === new Date().toDateString() ? time(n.updatedAt) : day(n.updatedAt)}</Muted></View>
        </View>
      )} />
  );
}
