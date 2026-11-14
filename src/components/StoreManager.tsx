import { Clock3, Edit3, ExternalLink, Heart, MapPin, Phone, Plus, Save, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { GroceryStore, Weekday } from '../types';
import { formatOpeningHours, weekdayLabels } from '../lib/stores';
import type { OpeningTimeRange } from '../types';

const weekdayOrder: Weekday[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const compactHours = (store: GroceryStore) => {
  const openDays = weekdayOrder.filter((day) => store.openingHours?.[day]?.length);
  if (!openDays.length) return 'Horaires non renseignés';
  const firstHours = formatOpeningHours(store.openingHours[openDays[0]]);
  const sameHours = openDays.every((day) => formatOpeningHours(store.openingHours[day]) === firstHours);
  if (sameHours && openDays.length === 6 && !store.openingHours?.sunday?.length) return `Lun-sam ${firstHours} · Dimanche fermé`;
  return openDays.map((day) => `${weekdayLabels[day].slice(0, 3)} ${formatOpeningHours(store.openingHours?.[day] ?? [])}`).join(' · ');
};

const emptyHours = (): Record<Weekday, OpeningTimeRange[]> => ({
  monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [],
});

const parseHoursInput = (value: string): OpeningTimeRange[] =>
  value.split('/').map((p) => p.trim()).filter(Boolean)
    .map((p) => { const [o, c] = p.split('-').map((s) => s.trim()); return o && c ? { open: o, close: c } : undefined; })
    .filter(Boolean) as OpeningTimeRange[];

interface StoreManagerProps {
  stores: GroceryStore[];
  onSaveStore: (store: GroceryStore) => void;
  onDeleteStore: (storeId: string) => void;
}

export function StoreManager({ stores, onSaveStore, onDeleteStore }: StoreManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [draft, setDraft] = useState<GroceryStore | null>(null);
  const [aliasesText, setAliasesText] = useState('');

  const startEdit = (store: GroceryStore) => {
    setDraft({ ...store });
    setAliasesText((store.aliases ?? []).join(', '));
    setEditingId(store.id);
    setIsAdding(false);
  };

  const startAdd = () => {
    const newStore: GroceryStore = {
      id: `store-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      name: '',
      shortName: '',
      enseigne: '',
      openingHours: emptyHours(),
      isFavorite: false,
      isActive: true,
      aliases: [],
    };
    setDraft(newStore);
    setAliasesText('');
    setEditingId(newStore.id);
    setIsAdding(true);
  };

  const saveDraft = () => {
    if (!draft || !draft.name.trim()) return;
    onSaveStore({
      ...draft,
      shortName: draft.shortName || draft.name,
      aliases: aliasesText.split(',').map((a) => a.trim()).filter(Boolean),
    });
    setEditingId(null);
    setDraft(null);
    setIsAdding(false);
  };

  const updateDraft = <K extends keyof GroceryStore>(key: K, value: GroceryStore[K]) =>
    setDraft((d) => d ? { ...d, [key]: value } : d);

  return (
    <section className="app-panel space-y-4 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-leaf-700">Profil</p>
          <h3 className="text-lg font-black text-stone-950">Mes magasins</h3>
        </div>
        <button type="button" className="secondary-button !min-h-10 !px-3" onClick={startAdd}>
          <Plus aria-hidden className="h-5 w-5" />
        </button>
      </div>

      <div className="space-y-3">
        {stores.map((store) => {
          if (editingId === store.id && draft) {
            return (
              <div key={store.id} className="rounded-[8px] border border-leaf-300 bg-oat-50 p-3 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="field-label">
                    Nom affiché
                    <input className="field mt-1" value={draft.name} onChange={(e) => updateDraft('name', e.target.value)} />
                  </label>
                  <label className="field-label">
                    Nom court
                    <input className="field mt-1" value={draft.shortName} onChange={(e) => updateDraft('shortName', e.target.value)} />
                  </label>
                </div>
                <label className="field-label">
                  Enseigne
                  <input className="field mt-1" value={draft.enseigne ?? ''} onChange={(e) => updateDraft('enseigne', e.target.value)} placeholder="Ex. Biocoop" />
                </label>
                <label className="field-label">
                  Adresse
                  <input className="field mt-1" value={draft.address ?? ''} onChange={(e) => updateDraft('address', e.target.value)} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="field-label">
                    Téléphone
                    <input className="field mt-1" type="tel" value={draft.phone ?? ''} onChange={(e) => updateDraft('phone', e.target.value)} />
                  </label>
                  <label className="field-label">
                    Site web
                    <input className="field mt-1" type="url" value={draft.website ?? ''} onChange={(e) => updateDraft('website', e.target.value)} placeholder="https://..." />
                  </label>
                </div>
                <label className="field-label">
                  Lien app / deep link (optionnel)
                  <input className="field mt-1" value={draft.appUrl ?? ''} onChange={(e) => updateDraft('appUrl', e.target.value)} placeholder="https://app.example.com" />
                </label>
                <label className="field-label">
                  Aliases pour reconnaissance ticket
                  <input className="field mt-1" value={aliasesText} onChange={(e) => setAliasesText(e.target.value)} placeholder="Ex. AUX FERMES DES RAYOLS, Les Rayols" />
                  <span className="text-xs text-stone-500">Séparés par des virgules</span>
                </label>
                <label className="field-label">
                  Notes
                  <textarea className="field mt-1 min-h-16 py-2" value={draft.notes ?? ''} onChange={(e) => updateDraft('notes', e.target.value)} />
                </label>
                <div className="flex gap-3">
                  <label className="chip justify-start">
                    <input type="checkbox" checked={Boolean(draft.isFavorite)} onChange={(e) => updateDraft('isFavorite', e.target.checked)} />
                    Favori
                  </label>
                  <label className="chip justify-start">
                    <input type="checkbox" checked={draft.isActive !== false} onChange={(e) => updateDraft('isActive', e.target.checked)} />
                    Actif
                  </label>
                </div>

                <details className="rounded-[8px] border border-leaf-100 bg-white p-3">
                  <summary className="cursor-pointer list-none text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
                    Horaires d'ouverture
                  </summary>
                  <div className="mt-3 space-y-2">
                    {weekdayOrder.map((day) => (
                      <label key={day} className="grid gap-1 text-sm">
                        <span className="font-bold text-stone-700">{weekdayLabels[day]}</span>
                        <input
                          className="field !min-h-12"
                          defaultValue={formatOpeningHours(draft.openingHours[day])}
                          onBlur={(e) => updateDraft('openingHours', {
                            ...draft.openingHours,
                            [day]: e.target.value.toLowerCase().includes('fermé') ? [] : parseHoursInput(e.target.value),
                          })}
                        />
                      </label>
                    ))}
                  </div>
                </details>

                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="primary-button" onClick={saveDraft}>
                    <Save aria-hidden className="h-4 w-4" />
                    Enregistrer
                  </button>
                  <button type="button" className="secondary-button" onClick={() => { setEditingId(null); setDraft(null); setIsAdding(false); }}>
                    <X aria-hidden className="h-4 w-4" />
                    Annuler
                  </button>
                </div>
              </div>
            );
          }

          return (
            <article key={store.id} className={`rounded-[8px] border bg-white p-3 ${store.isActive === false ? 'opacity-50 border-stone-200' : 'border-leaf-100'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="font-black text-stone-950">{store.name}</h4>
                    {store.isFavorite ? <Heart aria-hidden className="h-4 w-4 text-clay-500" fill="currentColor" /> : null}
                  </div>
                  {store.enseigne && store.enseigne !== store.name ? <p className="text-xs text-stone-500">{store.enseigne}</p> : null}
                  {store.address ? <p className="mt-1 flex items-center gap-1 text-sm text-stone-600"><MapPin aria-hidden className="h-3 w-3" />{store.address}</p> : null}
                  <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-leaf-700"><Clock3 aria-hidden className="h-3 w-3" />{compactHours(store)}</p>
                  {store.notes ? <p className="mt-1 text-xs leading-5 text-stone-500">{store.notes}</p> : null}
                </div>
                <div className="flex gap-1">
                  <button type="button" className="icon-button !h-10 !w-10" onClick={() => startEdit(store)} aria-label="Modifier">
                    <Edit3 aria-hidden className="h-4 w-4" />
                  </button>
                  <button type="button" className="icon-button !h-10 !w-10 !border-red-200 !text-red-600" onClick={() => onDeleteStore(store.id)} aria-label="Supprimer">
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {store.phone ? (
                  <a href={`tel:${store.phone.replace(/\s/g, '')}`} className="chip !min-h-9 !px-3 !text-xs">
                    <Phone aria-hidden className="h-3 w-3" /> {store.phone}
                  </a>
                ) : null}
                {store.website ? (
                  <a href={store.website} target="_blank" rel="noreferrer" className="chip !min-h-9 !px-3 !text-xs">
                    <ExternalLink aria-hidden className="h-3 w-3" /> Site
                  </a>
                ) : null}
                {store.isActive === false ? <span className="chip !min-h-9 !px-3 !text-xs !bg-stone-100">Archivé</span> : null}
              </div>
            </article>
          );
        })}

        {isAdding && draft && !stores.some((s) => s.id === draft.id) ? (
          <div className="rounded-[8px] border border-leaf-300 bg-oat-50 p-3 space-y-3">
            <h4 className="font-black text-stone-950">Nouveau magasin</h4>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">
                Nom affiché
                <input className="field mt-1" value={draft.name} onChange={(e) => updateDraft('name', e.target.value)} autoFocus />
              </label>
              <label className="field-label">
                Nom court
                <input className="field mt-1" value={draft.shortName} onChange={(e) => updateDraft('shortName', e.target.value)} />
              </label>
            </div>
            <label className="field-label">
              Enseigne
              <input className="field mt-1" value={draft.enseigne ?? ''} onChange={(e) => updateDraft('enseigne', e.target.value)} />
            </label>
            <label className="field-label">
              Aliases pour reconnaissance ticket
              <input className="field mt-1" value={aliasesText} onChange={(e) => setAliasesText(e.target.value)} placeholder="Séparés par des virgules" />
            </label>
            <div className="flex gap-3">
              <label className="chip justify-start">
                <input type="checkbox" checked={Boolean(draft.isFavorite)} onChange={(e) => updateDraft('isFavorite', e.target.checked)} />
                Favori
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="primary-button" onClick={saveDraft}>
                <Save aria-hidden className="h-4 w-4" />
                Ajouter
              </button>
              <button type="button" className="secondary-button" onClick={() => { setIsAdding(false); setDraft(null); }}>
                <X aria-hidden className="h-4 w-4" />
                Annuler
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
