import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { post, errorMessage } from '../api/client';
import { Badge, Button, Muted, s } from '../components/ui';
import { C } from '../theme';

export default function AssistantScreen() {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim()) return;
    const m = text.trim();
    setMsgs((x) => [...x, { role: 'user', text: m }]); setText(''); setBusy(true);
    try { const r = await post('/chat', { message: m, history: msgs.slice(-10) }); setMsgs((x) => [...x, { role: 'assistant', text: r.reply }]); } catch (e) { setMsgs((x) => [...x, { role: 'assistant', text: errorMessage(e) }]); } finally { setBusy(false); }
  };
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={{ padding: 16, gap: 6 }}>
          <View style={s.row}><Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: '700', flex: 1 }}>Assistant</Text><Badge>Phase 2</Badge></View>
          <Muted>Answers only from data your role can see. If it can't verify, it says so.</Muted>
        </View>
        <FlatList data={msgs} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 16, gap: 8 }}
          ListEmptyComponent={<Muted>Try: “How many Lawn Kurtas in M are at Gujrat shop?”</Muted>}
          renderItem={({ item }) => (
            <View style={{ alignSelf: item.role === 'user' ? 'flex-end' : 'flex-start', backgroundColor: item.role === 'user' ? C.ink : '#fff', padding: 12, borderRadius: 16, maxWidth: '85%' }}>
              <Text style={{ color: item.role === 'user' ? '#fff' : C.ink, fontSize: 15 }}>{item.text}</Text>
            </View>
          )} />
        <View style={[s.row, { padding: 12, backgroundColor: '#fff' }]}>
          <TextInput style={[s.input, { flex: 1 }]} value={text} onChangeText={setText} placeholder="Ask a question" accessibilityLabel="Message" onSubmitEditing={send} returnKeyType="send" />
          <Button title="Send" onPress={send} loading={busy} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
