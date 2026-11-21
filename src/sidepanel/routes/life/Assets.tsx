import { useState } from 'react';
import { Car, Laptop, Plus, Refrigerator, Sofa, Wrench, Home, Package } from 'lucide-react';
import { useNav } from '../../App';
import { useUnlocked } from '../../hooks';
import { DueBadge, Empty, errText, money, Sheet, useToast } from '../../ui';
import { createRecord, updateRecord } from '../../../data/repository';
import { ASSET_CATEGORIES, type LifeRecord } from '../../../shared/types';

type Asset = Extract<LifeRecord, { kind: 'asset' }>;
const ICONS: Record<(typeof ASSET_CATEGORIES)[number], JSX.Element> = {
  vehicle: <Car size={15} />, electronics: <Laptop size={15} />, appliance: <Refrigerator size={15} />, property: <Home size={15} />,
  furniture: <Sofa size={15} />, equipment: <Wrench size={15} />, other: <Package size={15} />,
};

export default function Assets() {
  const nav = useNav();
  const { records } = useUnlocked('asset');
  const [adding, setAdding] = useState(false);
  const [service, setService] = useState<Asset | null>(null);
  return (
    <div>
      <div className="row between" style={{ marginTop: 6 }}>
        <p className="page-sub" style={{ margin: 0 }}>Warranty, insurance and service dates feed your Today briefing.</p>
        <button className="btn sm primary" onClick={() => setAdding(true)}><Plus size={13} /> Add</button>
      </div>
      <div className="card flush" style={{ marginTop: 12 }}>
        {records.length === 0 ? <Empty icon={<Package size={20} />} title="No assets yet">Add a car, laptop or appliance to track warranty, insurance and servicing.</Empty> : (
          <ul className="list">
            {records.map((a) => (
              <li key={a.id} className="item">
                <div className="ico">{ICONS[a.data.category]}</div>
                <div className="grow" style={{ cursor: 'pointer' }} onClick={() => nav.openRecord(a.id)}>
                  <div className="title">{a.title} {a.demo && <span className="badge outline">DEMO</span>}</div>
                  <div className="meta">{[a.data.make, a.data.model].filter(Boolean).join(' ')}{a.data.price ? ` · ${money(a.data.price, a.data.currency)}` : ''}</div>
                  <div className="row wrap" style={{ marginTop: 4 }}>
                    {a.data.warrantyUntil && <DueBadge iso={a.data.warrantyUntil} prefix="Warranty " />}
                    {a.data.insuranceUntil && <DueBadge iso={a.data.insuranceUntil} prefix="Insurance " />}
                    {a.data.nextServiceDue && <DueBadge iso={a.data.nextServiceDue} prefix="Service " />}
                  </div>
                </div>
                <button className="btn sm ghost" onClick={() => setService(a)}>Log service</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {adding && <AddAsset onClose={() => setAdding(false)} />}
      {service && <LogService asset={service} onClose={() => setService(null)} />}
    </div>
  );
}

function AddAsset({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: '', category: 'electronics' as Asset['data']['category'], make: '', model: '', purchaseDate: '', price: '', currency: 'GBP', serialNumber: '', warrantyUntil: '', insuranceUntil: '', nextServiceDue: '' });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const opt = (v: string) => v || undefined;
  const save = async () => {
    try {
      await createRecord({ kind: 'asset', title: f.title, data: { category: f.category, make: opt(f.make), model: opt(f.model), purchaseDate: opt(f.purchaseDate), price: f.price ? Number(f.price) : undefined, currency: /^[A-Z]{3}$/.test(f.currency) ? f.currency : undefined, serialNumber: opt(f.serialNumber), warrantyUntil: opt(f.warrantyUntil), insuranceUntil: opt(f.insuranceUntil), nextServiceDue: opt(f.nextServiceDue), serviceHistory: [] } });
      toast('Asset added');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };
  return (
    <Sheet title="Add asset" onClose={onClose} actions={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.title.trim()} onClick={() => void save()}>Save</button></>}>
      <div className="form-grid">
        <label className="field full"><span>Name</span><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="field"><span>Category</span><select className="select" value={f.category} onChange={(e) => set('category', e.target.value)}>{ASSET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field"><span>Purchased</span><input className="input" type="date" value={f.purchaseDate} onChange={(e) => set('purchaseDate', e.target.value)} /></label>
        <label className="field"><span>Make</span><input className="input" value={f.make} onChange={(e) => set('make', e.target.value)} /></label>
        <label className="field"><span>Model</span><input className="input" value={f.model} onChange={(e) => set('model', e.target.value)} /></label>
        <label className="field"><span>Price</span><input className="input" type="number" min={0} value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
        <label className="field"><span>Currency</span><input className="input" maxLength={3} value={f.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} /></label>
        <label className="field full"><span>Serial number (optional)</span><input className="input" value={f.serialNumber} onChange={(e) => set('serialNumber', e.target.value)} /></label>
        <label className="field"><span>Warranty until</span><input className="input" type="date" value={f.warrantyUntil} onChange={(e) => set('warrantyUntil', e.target.value)} /></label>
        <label className="field"><span>Insurance until</span><input className="input" type="date" value={f.insuranceUntil} onChange={(e) => set('insuranceUntil', e.target.value)} /></label>
        <label className="field"><span>Next service</span><input className="input" type="date" value={f.nextServiceDue} onChange={(e) => set('nextServiceDue', e.target.value)} /></label>
      </div>
    </Sheet>
  );
}

function LogService({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const toast = useToast();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [next, setNext] = useState('');
  return (
    <Sheet title={`Service — ${asset.title}`} onClose={onClose} actions={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!note.trim()} onClick={async () => {
      try {
        await updateRecord(asset, { data: { serviceHistory: [...asset.data.serviceHistory, { date, note: note.slice(0, 500) }], nextServiceDue: next || asset.data.nextServiceDue } });
        toast('Service logged');
        onClose();
      } catch (e) {
        toast(errText(e), true);
      }
    }}>Save</button></>}>
      <div className="form-grid">
        <label className="field"><span>Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>Next service due</span><input className="input" type="date" value={next} onChange={(e) => setNext(e.target.value)} /></label>
        <label className="field full"><span>What was done</span><textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
    </Sheet>
  );
}
