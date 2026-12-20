import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { get, getData, patch, post, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { IconSearch } from '../components/icons';
import { Badge, Drawer, Empty, ErrorBox, Field, Loading, MoneyInput, Pager, useToast } from '../components/ui';
import { IconPlus } from '../components/icons';
import { asOf, day, rs, toPaisa } from '../format';

const GENDERS = [['', 'All'], ['women', 'Women'], ['men', 'Men'], ['kids', 'Kids']];

export default function Products() {
  const { can } = useAuth();
  const [gender, setGender] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useToast();
  const list = useQuery({ queryKey: ['products', gender, q, page], queryFn: () => get('/products', { gender: gender || undefined, q: q || undefined, page, limit: 12 }), placeholderData: keepPreviousData });
  const meta = list.data?.meta;
  const gc = meta?.genderCounts || {};
  const all = Object.values(gc).reduce((a, b) => a + b, 0);
  const current = selected || list.data?.data?.[0]?._id;

  return (
    <>
      <TopBar title="Products and variants" sub={meta ? `${all} products · ${meta.totalVariants.toLocaleString()} variants (size × colour) · ${asOf()}` : 'Loading'}>
        <div className="pill-box" style={{ flex: '0 1 320px' }}>
          <IconSearch /><label htmlFor="p-search" className="sr-only">Search products</label>
          <input id="p-search" placeholder="Search name, code or SKU" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </TopBar>
      <div className="row">
        <section className="card" style={{ flex: '3 1 560px' }}>
          <div className="card-head" style={{ gap: 8 }}>
            {GENDERS.map(([g, label]) => (
              <button key={g} type="button" className="chip" aria-pressed={gender === g} onClick={() => { setGender(g); setPage(1); }}>
                {label} <span className="count">{g ? gc[g] || 0 : all}</span>
              </button>
            ))}
            <div style={{ flex: 1 }} />
            {can('product:write') && <button type="button" className="btn accent" onClick={() => setCreating(true)}><IconPlus />New product</button>}
          </div>
          <ErrorBox error={list.error} onRetry={list.refetch} />
          {!list.data ? <Loading rows={6} /> : list.data.data.length === 0 ? <Empty>No products match. Try a different search.</Empty> : (
            <div className="table-wrap">
              <table className="t" style={{ minWidth: 640 }}>
                <thead><tr><th scope="col">Product</th><th scope="col">Category</th><th scope="col" className="num">Variants</th><th scope="col" className="num">Price (PKR)</th>{can('stock:read') && <th scope="col" className="num">Stock</th>}<th scope="col">Status</th></tr></thead>
                <tbody>
                  {list.data.data.map((p) => (
                    <tr key={p._id} className={`clickable ${current === p._id ? 'selected' : ''}`} onClick={() => setSelected(p._id)}>
                      <th scope="row"><button type="button" onClick={() => setSelected(p._id)} className="row-btn" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        {/* alt="" because the name is right next to it; loading="lazy" so rows below the fold fetch their photo only when scrolled to */}
                        {p.imageUrl && <img className="thumb" src={p.imageUrl} alt="" width="40" height="40" loading="lazy" decoding="async" />}
                        <span><span className="strong" style={{ display: 'block' }}>{p.name}</span><span className="sku" style={{ display: 'block' }}>{p.code} · {p.season || '—'}</span></span>
                      </button></th>
                      <td style={{ textTransform: 'capitalize' }}>{p.gender}{p.category ? ` · ${p.category}` : ''}</td>
                      <td className="num">{p.variantCount}</td>
                      <td className="num">{p.priceMin === p.priceMax ? rs(p.priceMin) : `${rs(p.priceMin)}–${rs(p.priceMax)}`}</td>
                      {can('stock:read') && <td className="num">{(p.stock ?? 0).toLocaleString()}</td>}
                      {/* Roles without stock:read get no stock figures from the API, so they see the product's status only. */}
                      <td>{p.status === 'draft' ? <Badge tone="neutral" icon="◌">Draft</Badge> : p.stock === null ? <Badge tone="ok" icon="●">Available</Badge> : p.out ? <Badge tone="crit" icon="■">{p.out} out</Badge> : p.low ? <Badge tone="warn" icon="▲">{p.low} low</Badge> : <Badge tone="ok" icon="●">In stock</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager meta={meta} page={page} setPage={setPage} />
        </section>
        {current && <ProductPanel id={current} onToast={setToast} />}
      </div>
      {creating && <NewProduct onClose={() => setCreating(false)} onDone={(p) => { setCreating(false); setSelected(p._id); setToast(`${p.name} created`); }} />}
      {toast}
    </>
  );
}

function ProductPanel({ id, onToast }) {
  const { can } = useAuth();
  const [loc, setLoc] = useState('');
  const [cell, setCell] = useState(null);
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['product', id], queryFn: () => getData(`/products/${id}`) });
  const p = q.data;
  const sizes = useMemo(() => (p ? [...new Set(p.variants.map((v) => v.size))] : []), [p]);
  const colors = useMemo(() => (p ? [...new Set(p.variants.map((v) => v.color))] : []), [p]);
  if (!p) return <section className="card panel"><Loading rows={8} /></section>;
  const first = p.variants[0];
  const qty = (v) => (loc ? v.stock[loc] ?? 0 : v.total);
  const min = (v) => (loc ? v.minStock : v.minStock * p.locations.length);
  const selectedVariant = cell && p.variants.find((v) => v._id === cell);

  return (
    <section className="card panel" aria-label={`${p.name} details`}>
      <div className="card-head"><div style={{ flex: 1 }}><h2>{p.name}</h2><div className="small muted" style={{ textTransform: 'capitalize' }}>{p.gender} · {p.attributes?.fabric || '—'} · {p.attributes?.fit || '—'} fit{p.launchedAt ? ` · Launched ${day(p.launchedAt)}` : ''}</div></div>
        {p.status === 'draft' && can('product:write') && <ActivateButton p={p} onToast={onToast} />}
      </div>
      {p.imageUrl && <img className="thumb big" src={p.imageUrl} alt={`${p.name}, product photo`} loading="lazy" decoding="async" />}
      {first && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${p.canSeeCost ? 3 : first.wholesalePrice !== undefined ? 2 : 1}, 1fr)`, gap: 8 }}>
          <div className="stat-mini"><span className="small ink2">Selling</span><b>{rs(first.sellingPrice)}</b></div>
          {first.wholesalePrice !== undefined && <div className="stat-mini"><span className="small ink2">Wholesale</span><b>{rs(first.wholesalePrice)}</b></div>}
          {p.canSeeCost && <div className="stat-mini"><span className="small ink2">Cost</span><b>{rs(first.costPrice)}</b></div>}
        </div>
      )}
      {!p.canSeeStock ? <SizesAndColours p={p} sizes={sizes} colors={colors} /> : <>
      <div className="card-head"><h3 style={{ flex: 1 }}>Stock by size and colour</h3>
        <label><span className="sr-only">Location</span>
          <select className="input" style={{ height: 36, width: 'auto' }} value={loc} onChange={(e) => setLoc(e.target.value)}>
            {/* A single-shop user only gets their own shop back, so "All locations" would mislabel it. */}
            <option value="">{p.locations.length === 1 ? p.locations[0].name : 'All locations'}</option>
            {p.locations.length > 1 && p.locations.map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}
          </select>
        </label>
      </div>
      <div className="table-wrap">
        <table className="t matrix">
          <thead><tr><th scope="col">Size</th>{colors.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {sizes.map((s) => (
              <tr key={s}><th scope="row">{s}</th>
                {colors.map((c) => {
                  const v = p.variants.find((x) => x.size === s && x.color === c);
                  if (!v) return <td key={c}>—</td>;
                  const n = qty(v);
                  const state = n === 0 ? 'out' : n < min(v) ? 'low' : '';
                  return <td key={c}><button type="button" className={state} aria-label={`${s} ${c}: ${n} in stock${state ? `, ${state}` : ''}`} aria-pressed={cell === v._id} onClick={() => setCell(v._id)}>{state === 'low' ? '▲ ' : state === 'out' ? '■ ' : ''}{n}</button></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}><span className="mono warn-t">▲</span> below minimum stock, <span className="mono neg">■</span> out. Select a cell to see SKU, stock per location and prices.</p>
      {/* key: remount per variant, otherwise the form keeps the first variant's prices and Save writes them to the next one */}
      {selectedVariant && <VariantEditor key={selectedVariant._id} v={selectedVariant} locations={p.locations} canEdit={can('product:write')} canSeeCost={p.canSeeCost} onToast={onToast} productId={p._id} />}
      </>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {can('product:write') && <button type="button" className="btn ghost" onClick={() => setAdding(true)}><IconPlus />Add variant</button>}
        {can('stock:read') && <Link className="btn" to={`/stock?q=${encodeURIComponent(p.code)}`}>View stock</Link>}
      </div>
      {adding && <AddVariant product={p} onClose={() => setAdding(false)} onToast={onToast} />}
    </section>
  );
}

/** Size × colour grid without stock, for roles that may see the range but not stock levels. */
function SizesAndColours({ p, sizes, colors }) {
  return (
    <>
      <div className="card-head"><h3 style={{ flex: 1 }}>Sizes and colours</h3></div>
      <div className="table-wrap">
        <table className="t matrix">
          <thead><tr><th scope="col">Size</th>{colors.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {sizes.map((s) => (
              <tr key={s}><th scope="row">{s}</th>
                {colors.map((c) => {
                  const v = p.variants.find((x) => x.size === s && x.color === c);
                  return <td key={c} className="sku">{v ? v.sku : '—'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Stock levels are not part of your role.</p>
    </>
  );
}

function ActivateButton({ p, onToast }) {
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: () => patch(`/products/${p._id}`, { status: 'active' }), onSuccess: () => { qc.invalidateQueries(); onToast(`${p.name} is now active`); } });
  return <button type="button" className="btn sm accent" onClick={() => m.mutate()} disabled={m.isPending}>Make active</button>;
}

function VariantEditor({ v, locations, canEdit, canSeeCost, onToast, productId }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ sellingPrice: rs(v.sellingPrice).replace(/,/g, ''), wholesalePrice: v.wholesalePrice !== undefined ? rs(v.wholesalePrice).replace(/,/g, '') : '', costPrice: v.costPrice !== undefined ? rs(v.costPrice).replace(/,/g, '') : '', minStock: String(v.minStock) });
  const m = useMutation({
    mutationFn: () => patch(`/variants/${v._id}`, { sellingPrice: toPaisa(f.sellingPrice), wholesalePrice: toPaisa(f.wholesalePrice), costPrice: toPaisa(f.costPrice), minStock: Number(f.minStock) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['product', productId] }); onToast(`${v.sku} saved`); },
  });
  return (
    <div className="inset">
      <div><span className="strong">{v.size} / {v.color}</span> <span className="sku">· {v.sku}</span></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{locations.map((l) => <Badge key={l._id} tone="neutral">{l.name}: {v.stock[l._id] ?? 0}</Badge>)}</div>
      {canEdit && canSeeCost ? (
        <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <Field label="Selling (PKR)" id="vs"><MoneyInput id="vs" value={f.sellingPrice} onChange={(x) => setF({ ...f, sellingPrice: x })} /></Field>
            <Field label="Wholesale (PKR)" id="vw"><MoneyInput id="vw" value={f.wholesalePrice} onChange={(x) => setF({ ...f, wholesalePrice: x })} /></Field>
            <Field label="Cost (PKR)" id="vc"><MoneyInput id="vc" value={f.costPrice} onChange={(x) => setF({ ...f, costPrice: x })} /></Field>
            <Field label="Minimum stock" id="vm"><MoneyInput id="vm" value={f.minStock} onChange={(x) => setF({ ...f, minStock: x })} /></Field>
          </div>
          {m.error && <div className="err" role="alert">{errorMessage(m.error)}</div>}
          <button className="btn sm" type="submit" disabled={m.isPending}>{m.isPending ? 'Saving…' : 'Save variant'}</button>
        </form>
      ) : <div className="small">Selling PKR {rs(v.sellingPrice)} · minimum stock {v.minStock}</div>}
    </div>
  );
}

function AddVariant({ product, onClose, onToast }) {
  const qc = useQueryClient();
  const f0 = product.variants[0];
  const [f, setF] = useState({ size: '', color: '', sellingPrice: f0 ? String(f0.sellingPrice / 100) : '', wholesalePrice: f0?.wholesalePrice ? String(f0.wholesalePrice / 100) : '', costPrice: f0?.costPrice ? String(f0.costPrice / 100) : '', minStock: '10' });
  const m = useMutation({
    mutationFn: () => post(`/products/${product._id}/variants`, { size: f.size, color: f.color, sellingPrice: toPaisa(f.sellingPrice), wholesalePrice: toPaisa(f.wholesalePrice), costPrice: toPaisa(f.costPrice), minStock: Number(f.minStock) }),
    onSuccess: (v) => { qc.invalidateQueries(); onToast(`Added ${v.sku}`); onClose(); },
  });
  return (
    <Drawer title={`Add variant to ${product.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="form-grid">
          <Field label="Size *" id="as"><input id="as" className="input" required value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></Field>
          <Field label="Colour *" id="ac"><input id="ac" className="input" required value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></Field>
          <Field label="Selling price (PKR) *" id="asp"><MoneyInput id="asp" required value={f.sellingPrice} onChange={(x) => setF({ ...f, sellingPrice: x })} /></Field>
          <Field label="Wholesale price (PKR) *" id="awp"><MoneyInput id="awp" required value={f.wholesalePrice} onChange={(x) => setF({ ...f, wholesalePrice: x })} /></Field>
          <Field label="Cost price (PKR) *" id="acp"><MoneyInput id="acp" required value={f.costPrice} onChange={(x) => setF({ ...f, costPrice: x })} /></Field>
          <Field label="Minimum stock" id="ams"><MoneyInput id="ams" value={f.minStock} onChange={(x) => setF({ ...f, minStock: x })} /></Field>
        </div>
        <p className="hint" style={{ margin: 0 }}>The SKU is made from the product code, size and colour. New variants start with zero stock; use Receive stock to add units.</p>
        {m.error && <div className="banner error" role="alert">{errorMessage(m.error)}</div>}
        <button className="btn accent" type="submit" disabled={m.isPending}>{m.isPending ? 'Adding…' : 'Add variant'}</button>
      </form>
    </Drawer>
  );
}

function NewProduct({ onClose, onDone }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => getData('/categories') });
  const [f, setF] = useState({ name: '', code: '', gender: 'women', categoryId: '', season: 'Winter 26', fabric: '', fit: 'Regular', sizes: 'S, M, L, XL', colors: '', sellingPrice: '', wholesalePrice: '', costPrice: '', minStock: '10', status: 'active' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const sizes = f.sizes.split(',').map((s) => s.trim()).filter(Boolean);
  const colors = f.colors.split(',').map((s) => s.trim()).filter(Boolean);
  const m = useMutation({
    mutationFn: () => post('/products', {
      name: f.name, code: f.code, gender: f.gender, categoryId: f.categoryId || undefined, season: f.season, status: f.status, launchedAt: new Date().toISOString(),
      attributes: { fabric: f.fabric || undefined, fit: f.fit || undefined }, sizes, colors,
      sellingPrice: toPaisa(f.sellingPrice), wholesalePrice: toPaisa(f.wholesalePrice), costPrice: toPaisa(f.costPrice), minStock: Number(f.minStock || 0),
    }),
    onSuccess: onDone,
    onError: (e) => setErr(errorMessage(e)),
  });
  const submit = (e) => {
    e.preventDefault();
    if (!f.name || !f.code || !sizes.length || !colors.length || !f.sellingPrice || !f.wholesalePrice || !f.costPrice) { setErr('Fill in every field marked *.'); return; }
    if (Number(f.costPrice) > Number(f.wholesalePrice) || Number(f.wholesalePrice) > Number(f.sellingPrice)) { setErr('Prices should go cost ≤ wholesale ≤ selling.'); return; }
    setErr(''); m.mutate();
  };
  return (
    <Drawer title="New product" onClose={onClose}>
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="form-grid">
          <Field label="Product name *" id="np-name"><input id="np-name" className="input" value={f.name} onChange={set('name')} placeholder="e.g. Fleece Hoodie" /></Field>
          <Field label="Code (SKU prefix) *" id="np-code" hint="Letters, numbers, dashes. e.g. FH-BS"><input id="np-code" className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="For" id="np-g"><select id="np-g" className="input" value={f.gender} onChange={set('gender')}><option value="women">Women</option><option value="men">Men</option><option value="kids">Kids</option><option value="unisex">Unisex</option></select></Field>
          <Field label="Category" id="np-c"><select id="np-c" className="input" value={f.categoryId} onChange={set('categoryId')}><option value="">None</option>{(cats.data || []).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>
          <Field label="Season" id="np-s"><input id="np-s" className="input" value={f.season} onChange={set('season')} /></Field>
          <Field label="Fabric" id="np-f"><input id="np-f" className="input" value={f.fabric} onChange={set('fabric')} /></Field>
        </div>
        <h3>Variants</h3>
        <div className="form-grid">
          <Field label="Sizes *" id="np-sz" hint="Comma separated"><input id="np-sz" className="input" value={f.sizes} onChange={set('sizes')} /></Field>
          <Field label="Colours *" id="np-cl" hint="Comma separated, e.g. Black, Navy, Olive"><input id="np-cl" className="input" value={f.colors} onChange={set('colors')} /></Field>
          <Field label="Selling price (PKR) *" id="np-sp"><MoneyInput id="np-sp" value={f.sellingPrice} onChange={(x) => setF({ ...f, sellingPrice: x })} /></Field>
          <Field label="Wholesale price (PKR) *" id="np-wp"><MoneyInput id="np-wp" value={f.wholesalePrice} onChange={(x) => setF({ ...f, wholesalePrice: x })} /></Field>
          <Field label="Cost price (PKR) *" id="np-cp"><MoneyInput id="np-cp" value={f.costPrice} onChange={(x) => setF({ ...f, costPrice: x })} /></Field>
          <Field label="Minimum stock per location" id="np-ms"><MoneyInput id="np-ms" value={f.minStock} onChange={(x) => setF({ ...f, minStock: x })} /></Field>
        </div>
        <div className="banner info">This creates {sizes.length * colors.length || 0} variants ({sizes.length} sizes × {colors.length} colours), each with its own SKU and zero stock.</div>
        <Field label="Status" id="np-st"><select id="np-st" className="input" value={f.status} onChange={set('status')}><option value="active">Active (can be sold)</option><option value="draft">Draft</option></select></Field>
        {err && <div className="banner error" role="alert">{err}</div>}
        <button className="btn accent" type="submit" disabled={m.isPending}>{m.isPending ? 'Creating…' : 'Create product'}</button>
      </form>
    </Drawer>
  );
}
