import { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, getData, errorMessage } from '../api/client';
import { AlertRow, Button, ErrorText, Loading, Muted, s } from '../components/ui';
import { day, time } from '../theme';

// In-app notifications (low stock, transfers, credit). Push via FCM comes later with a development build.
export default function NotificationsScreen() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const insets = useSafeAreaInsets();
  const load = useCallback(async () => { try { setItems(await getData('/notifications')); setError(''); } catch (e) { setError(errorMessage(e)); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Optimistic: marking alerts read is harmless, so the screen updates at once and rolls back if the server
  // refuses. Sales, payments and stock never do this; those screens wait for the server's answer.
  const markRead = async (match, request) => {
    const before = items;
    setItems((list) => list.map((n) => (match(n) ? { ...n, read: true } : n)));
    try { await request(); } catch (e) { setItems(before); setError(errorMessage(e)); }
  };
  const readAll = () => markRead(() => true, () => api.patch('/notifications/read-all'));
  const open = (n) => { if (!n.read) markRead((x) => x._id === n._id, () => api.patch(`/notifications/${n._id}/read`)); };
  if (!items) return error ? <View style={[s.screen, { padding: 16 }]}><ErrorText>{error}</ErrorText></View> : <View style={s.screen}><Loading /></View>;
  const unread = items.filter((n) => !n.read).length;
  return (
    <FlatList style={s.screen} data={items} keyExtractor={(n) => n._id} contentContainerStyle={{ padding: 16, paddingBottom: 16 + insets.bottom, gap: 8 }}
      ListHeaderComponent={(
        <View style={{ gap: 6, marginBottom: 6 }}>
          <ErrorText>{error}</ErrorText>
          {items.length ? <Button title={unread ? `Mark all read (${unread})` : 'All read'} variant="ghost" onPress={readAll} disabled={!unread} /> : null}
        </View>
      )}
      ListEmptyComponent={<Muted>Nothing new</Muted>}
      renderItem={({ item: n }) => (
        <AlertRow severity={n.severity} read={n.read} onPress={() => open(n)} title={n.title}
          message={`${n.message} · ${new Date(n.updatedAt).toDateString() === new Date().toDateString() ? time(n.updatedAt) : day(n.updatedAt)}`} />
      )} />
  );
}
