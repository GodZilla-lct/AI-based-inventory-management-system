import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getData, post, errorMessage, newKey } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, Chip, ErrorText, H2, Loading, Muted, s } from '../components/ui';
import { C, R, pkr, rs } from '../theme';

export default function NewSaleScreen({ navigation }) {
  const { user } = useAuth();
  const locationId = user.locations?.[0]?._id;
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [product, setProduct] = useState(null);
  const [color, setColor] = useState(null);
  const [size, setSize] = useState(null);
  const [qty, setQty] = useState(1);
  const [cart, setCart] = useState([]);
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newKey);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(async () => {
      setSearching(true);
      try { setResults(await getData('/variants/search', { q, locationId, limit: 8 })); } catch (e) { setError(errorMessage(e)); } finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, locationId]);

  const colors = useMemo(() => (product ? [...new Set(product.variants.map((v) => v.color))] : []), [product]);
  const sizes = useMemo(() => (product && color ? product.variants.filter((v) => v.color === color) : []), [product, color]);
  const variant = sizes.find((v) => v.size === size);
  const inCart = (id) => cart.find((c) => c._id === id)?.qty || 0;
  const max = variant ? variant.available - inCart(variant._id) : 0;
  const total = cart.reduce((a, c) => a + c.sellingPrice * c.qty, 0);
  const tenderedPaisa = tendered ? Number(tendered) * 100 : total;

  const pick = (p) => { setProduct(p); setColor(p.variants[0]?.color); setSize(null); setQty(1); setQ(''); setResults([]); };
  const add = () => {
    if (!variant) return;
    setCart((c) => (c.some((x) => x._id === variant._id) ? c.map((x) => (x._id === variant._id ? { ...x, qty: x.qty + qty } : x)) : [...c, { ...variant, name: product.name, qty }]));
    setSize(null); setQty(1);
  };
  const pay = async () => {
    setError(''); setBusy(true);
    try {
      const sale = await post('/sales', {
        locationId, idempotencyKey: key, items: cart.map((c) => ({ variantId: c._id, quantity: c.qty })),
        payment: { method, tendered: method === 'cash' ? tenderedPaisa : undefined, wallet: method === 'digital' ? 'jazzcash' : undefined },
      });
      setCart([]); setProduct(null); setTendered(''); setKey(newKey());
      navigation.navigate('Receipt', { number: sale.receipts[0].number, fresh: true });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  if (!locationId) return <SafeAreaView style={[s.screen, { padding: 20 }]}><Muted>Your account is not assigned to a shop. Ask your admin.</Muted></SafeAreaView>;

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View><Text accessibilityRole="header" style={{ color: C.ink, fontSize: 26, fontWeight: '500' }}>New sale</Text><Muted>{user.locations[0].name}</Muted></View>
        <View style={{ gap: 6 }}>
          <Text style={s.label} nativeID="find">Find item</Text>
          <TextInput accessibilityLabelledBy="find" style={s.input} placeholderTextColor={C.muted} placeholder="Product name or SKU" value={q} onChangeText={setQ} autoCorrect={false} />
          {searching && <Loading />}
          {results.map((p) => (
            <Pressable key={p.productId} onPress={() => pick(p)} accessibilityRole="button" style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, padding: 12, borderRadius: R.md, minHeight: 52 }}>
              <Text style={{ color: C.ink, fontWeight: '500' }}>{p.name}</Text><Muted>{p.code} · PKR {rs(p.variants[0]?.sellingPrice)} · {p.variants.reduce((a, v) => a + v.available, 0)} here</Muted>
            </Pressable>
          ))}
        </View>
        {product && (
          <Card>
            <H2>{product.name}</H2>
            <Muted>PKR {rs(product.variants[0].sellingPrice)} · {product.code}</Muted>
            <Text style={s.label}>Colour: {color}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{colors.map((c) => <Chip key={c} label={c} selected={c === color} onPress={() => { setColor(c); setSize(null); }} />)}</View>
            <Text style={s.label}>Size · number = in stock here</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {sizes.map((v) => {
                const left = v.available - inCart(v._id);
                return (
                  <Pressable key={v._id} disabled={left < 1} onPress={() => { setSize(v.size); setQty(1); }} accessibilityRole="button" accessibilityState={{ selected: size === v.size, disabled: left < 1 }} accessibilityLabel={`Size ${v.size}, ${left} in stock`}
                    style={{ minWidth: 64, minHeight: 56, borderRadius: R.md, borderWidth: 1, borderColor: size === v.size ? C.fill : C.line2, backgroundColor: size === v.size ? C.fill : left < 1 ? C.raised : C.card, alignItems: 'center', justifyContent: 'center', opacity: left < 1 ? 0.5 : 1 }}>
                    <Text style={{ fontWeight: '500', color: size === v.size ? C.onFill : C.ink }}>{v.size}</Text>
                    <Text style={{ fontSize: 12, color: size === v.size ? C.onFill : left < v.minStock ? C.warn : C.muted }}>{left < 1 ? 'none' : left}</Text>
                  </Pressable>
                );
              })}
            </View>
            {variant && (
              <>
                <View style={s.row}>
                  <Text style={[s.label, { flex: 1 }]}>Quantity</Text>
                  <Pressable onPress={() => setQty(Math.max(1, qty - 1))} accessibilityRole="button" accessibilityLabel="One less" style={stepper()}><Text style={{ color: C.ink, fontSize: 22 }}>−</Text></Pressable>
                  <Text accessibilityLiveRegion="polite" style={{ color: C.ink, fontSize: 20, fontWeight: '500', minWidth: 30, textAlign: 'center' }}>{qty}</Text>
                  <Pressable onPress={() => setQty(Math.min(max, qty + 1))} disabled={qty >= max} accessibilityRole="button" accessibilityLabel="One more" style={[stepper(), qty >= max && { opacity: 0.4 }]}><Text style={{ color: C.ink, fontSize: 22 }}>+</Text></Pressable>
                </View>
                {qty >= max && <Muted style={{ color: C.warn }}>That's all {variant.available} in this shop. Ask the assistant or request a transfer for more.</Muted>}
                <Button title={`Add to cart · ${pkr(variant.sellingPrice * qty)}`} onPress={add} />
              </>
            )}
          </Card>
        )}
        <Card>
          <H2>Cart · {cart.length} line{cart.length === 1 ? '' : 's'}</H2>
          {cart.length === 0 && <Muted>Search for an item to start.</Muted>}
          {cart.map((c) => (
            <View key={c._id} style={[s.row, { paddingVertical: 6 }]}>
              <View style={{ flex: 1 }}><Text style={{ color: C.ink, fontWeight: '500' }}>{c.name}</Text><Muted>{c.size} / {c.color} × {c.qty}</Muted></View>
              <Text style={{ color: C.ink, fontWeight: '500' }}>{rs(c.sellingPrice * c.qty)}</Text>
              <Pressable onPress={() => setCart(cart.filter((x) => x._id !== c._id))} accessibilityRole="button" accessibilityLabel={`Remove ${c.name}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.ink, fontSize: 18 }}>×</Text></Pressable>
            </View>
          ))}
          <View style={[s.row, { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }]}><Text style={{ color: C.ink, flex: 1, fontSize: 18 }}>Total</Text><Text style={{ color: C.ink, fontSize: 22, fontWeight: '500' }}>{pkr(total)}</Text></View>
          {cart.length > 0 && (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}><Chip label="Cash" selected={method === 'cash'} onPress={() => setMethod('cash')} /><Chip label="JazzCash / Easypaisa" selected={method === 'digital'} onPress={() => setMethod('digital')} /></View>
              {method === 'cash' && (
                <View style={{ gap: 6 }}>
                  <Text style={s.label} nativeID="cash">Cash received (PKR)</Text>
                  <TextInput accessibilityLabelledBy="cash" style={s.input} keyboardType="number-pad" placeholderTextColor={C.muted} placeholder={`Exact: ${rs(total)}`} value={tendered} onChangeText={(t) => setTendered(t.replace(/\D/g, ''))} />
                  {tendered ? <Muted style={{ color: tenderedPaisa < total ? C.crit : C.ink }}>{tenderedPaisa < total ? 'Less than the total' : `Change: PKR ${rs(tenderedPaisa - total)}`}</Muted> : null}
                </View>
              )}
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <Button title={`Take payment${cart.length ? ` · ${pkr(total)}` : ''}`} variant="accent" disabled={!cart.length || (method === 'cash' && tenderedPaisa < total)} loading={busy} onPress={pay} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
// A function, so it picks up the current mood's colours.
const stepper = () => ({ width: 48, height: 48, borderRadius: R.md, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' });
