import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, getData, errorMessage } from '../api/client';
import { AlertRow, Button, ErrorText, Loading, Muted, s } from '../components/ui';
import { C, day, time } from '../theme';

// In-app notifications (low stock, transfers, credit). Push via FCM comes later with a development build.
export default function NotificationsScreen() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const insets = useSafeAreaInsets();
  const load = useCallback(async () => { try { setItems(await getData('/notifications')); } catch (e) { setError(errorMessage(e)); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const readAll = async () => { await api.patch('/notifications/read-all'); load(); };
  if (!items) return error ? <View style={[s.screen, { padding: 16 }]}><ErrorText>{error}</ErrorText></View> : <View style={s.screen}><Loading /></View>;
  return (
    <FlatList style={s.screen} data={items} keyExtractor={(n) => n._id} contentContainerStyle={{ padding: 16, paddingBottom: 16 + insets.bottom, gap: 8 }}
      ListHeaderComponent={items.length ? <Button title="Mark all read" variant="ghost" onPress={readAll} style={{ marginBottom: 6 }} /> : null}
      ListEmptyComponent={<Muted>Nothing new</Muted>}
      renderItem={({ item: n }) => (
        <AlertRow severity={n.severity} title={n.title} message={`${n.message} · ${new Date(n.updatedAt).toDateString() === new Date().toDateString() ? time(n.updatedAt) : day(n.updatedAt)}`} style={{ opacity: n.read ? 0.6 : 1 }} />
      )} />
  );
}
