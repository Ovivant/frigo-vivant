import { BookOpen, CalendarDays, ChevronRight, Cloud, CookingPot, Download, ExternalLink, Info, LogIn, LogOut, MapPin, Plus, RefreshCw, Upload, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { StorageLocationManager } from '../components/StorageLocationManager';
import { StoreManager } from '../components/StoreManager';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { getElevenLabsVoiceStatus, getFrenchVoices, speakBasil, stopSpeaking } from '../lib/voice';
import type { BasilVoicePreferences, DefaultExpirationDays, FoodOwner, GroceryStore, KitchenEquipment, MealWindow, StorageIcon, StorageLocation, UserProfile } from '../types';

// Le bouton Google n'apparaît que si le fournisseur est activé dans Supabase
// (variable VITE_SUPABASE_GOOGLE_ENABLED=1 sur Netlify).
const googleEnabled = (import.meta.env?.VITE_SUPABASE_GOOGLE_ENABLED ?? '').trim() === '1';

const splitList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

interface ProfilePageProps {
  profile: UserProfile;
  locations: StorageLocation[];
  stores: GroceryStore[];
  onUpdateProfile: (profile: UserProfile) => void;
  onRenameLocation: (id: string, name: string) => void;
  onAddLocation: (name: string, icon?: StorageIcon) => void;
  onToggleLocationVisible: (id: string, visible: boolean) => void;
  onMoveLocation: (id: string, direction: 'up' | 'down') => void;
  onSaveStore: (store: GroceryStore) => void;
  onDeleteStore: (storeId: string) => void;
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
  remoteSyncStatus: string;
  lastUpdatedAt: string;
  onSyncNow: () => Promise<void>;
  onRestoreRemote: () => Promise<void>;
  onKeepLocal: () => Promise<void>;
  onExportRecovery: () => void;
  authEmail?: string | null;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string) => Promise<boolean>;
  onSignInPassword: (email: string, password: string) => Promise<boolean>;
  onSetPassword: (password: string) => Promise<boolean>;
  onChangeEmail: (email: string) => Promise<boolean>;
  onSignOut: () => Promise<void>;
  onConnectCalendar: () => Promise<void>;
  onSyncCalendar: () => Promise<void>;
  calendarSyncStatus: string;
}

// Champ mot de passe avec un petit bouton « Voir » / « Masquer ».
function PasswordField({ className = '', ...props }: ComponentProps<'input'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input {...props} className={`field pr-16 ${className}`} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] px-2 py-1 text-xs font-bold text-stone-600 hover:bg-stone-100"
        aria-pressed={visible}
        aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? 'Masquer' : 'Voir'}
      </button>
    </div>
  );
}

export function ProfilePage({
  profile,
  locations,
  stores,
  onUpdateProfile,
  onRenameLocation,
  onAddLocation,
  onToggleLocationVisible,
  onMoveLocation,
  onSaveStore,
  onDeleteStore,
  onExport,
  onImport,
  remoteSyncStatus,
  lastUpdatedAt,
  onSyncNow,
  onRestoreRemote,
  onKeepLocal,
  onExportRecovery,
  authEmail,
  onSignInGoogle,
  onSignInEmail,
  onSignInPassword,
  onSetPassword,
  onChangeEmail,
  onSignOut,
  onConnectCalendar,
  onSyncCalendar,
  calendarSyncStatus,
}: ProfilePageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importMessage, setImportMessage] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [confirmRemoteRestore, setConfirmRemoteRestore] = useState(false);
  const [confirmKeepLocal, setConfirmKeepLocal] = useState(false);
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [newEquipment, setNewEquipment] = useState('');
  const [frenchVoices, setFrenchVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [elevenLabsStatus, setElevenLabsStatus] = useState('Vérification d’ElevenLabs…');
  const syncTone = remoteSyncStatus.includes('sauvegardé') || remoteSyncStatus.includes('prêt') || remoteSyncStatus.includes('chargées')
    ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
    : remoteSyncStatus.includes('impossible') || remoteSyncStatus.includes('vérifier') || remoteSyncStatus.includes('non connecté')
      ? 'border-orange-200 bg-orange-50 text-orange-900'
      : 'border-stone-200 bg-stone-50 text-stone-700';

  const update = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) => onUpdateProfile({ ...profile, [key]: value });
  const voicePreferences: BasilVoicePreferences = {
    provider: profile.basilVoice?.provider ?? 'appareil',
    rate: profile.basilVoice?.rate ?? 0.92,
    pitch: profile.basilVoice?.pitch ?? 1.02,
    voiceURI: profile.basilVoice?.voiceURI,
    elevenLabsVoiceId: profile.basilVoice?.elevenLabsVoiceId,
  };
  const updateVoice = (changes: Partial<BasilVoicePreferences>) => update('basilVoice', { ...voicePreferences, ...changes });

  useEffect(() => {
    const loadVoices = () => setFrenchVoices(getFrenchVoices());
    loadVoices();
    window.speechSynthesis?.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis?.removeEventListener('voiceschanged', loadVoices);
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getElevenLabsVoiceStatus().then((status) => {
      if (!cancelled) setElevenLabsStatus(status.message);
    });
    return () => { cancelled = true; };
  }, []);

  return (
    <>
      <section className="app-panel p-4">
        <p className="text-sm font-bold text-leaf-700">Profil</p>
        <h2 className="text-2xl font-black text-stone-950">{profile.name ? `Préférences de ${profile.name}` : 'Mes préférences'}</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          L’app reste utilisable hors ligne. Les données sont enregistrées sur l’appareil, puis synchronisées quand Supabase est disponible.
        </p>
      </section>

      <nav className="app-panel p-4" aria-label="Sommaire du compte">
        <h3 className="text-lg font-black text-stone-950">Sommaire</h3>
        <div className="mt-3 grid divide-y divide-stone-100">
          {[
            ['profil-alimentation', 'Alimentation'],
            ['profil-cuisine', 'Cuisine & rythme'],
            ['profil-lieu', 'Ville et horaires'],
            ['profil-preferences', 'Préférences'],
            ['profil-stockage', 'Stockage'],
            ['profil-donnees', 'Données et sauvegarde'],
            ['profil-google', 'Compte et connexion'],
          ].map(([id, label]) => <a key={id} href={`#${id}`} className="flex min-h-11 items-center justify-between text-sm font-bold text-stone-700"><span>{label}</span><ChevronRight aria-hidden className="h-4 w-4 text-stone-400" /></a>)}
        </div>
      </nav>

      <section id="profil-alimentation" className="app-panel scroll-mt-24 space-y-4 p-4">
        <h3 className="text-lg font-black text-stone-950">Alimentation</h3>
        <label className="field-label">
          Prénom
          <input className="field mt-1" value={profile.name} onChange={(event) => update('name', event.target.value)} />
        </label>
        <label className="field-label">
          Régime alimentaire
          <textarea className="field mt-1 min-h-24 py-3" value={profile.dietNotes} onChange={(event) => update('dietNotes', event.target.value)} />
        </label>
        <label className="field-label">
          Aliments interdits
          <input
            className="field mt-1"
            value={profile.forbiddenFoods.join(', ')}
            onChange={(event) => update('forbiddenFoods', splitList(event.target.value))}
            placeholder="Ex. porc, alcool"
          />
        </label>
        <label className="field-label">
          Allergies
          <input
            className="field mt-1"
            value={(profile.allergies ?? []).join(', ')}
            onChange={(event) => update('allergies', splitList(event.target.value))}
            placeholder="Ex. arachide, fruits à coque, crustacés"
          />
        </label>
        <label className="field-label">
          Aliments à limiter
          <input
            className="field mt-1"
            value={profile.limitedFoods.join(', ')}
            onChange={(event) => update('limitedFoods', splitList(event.target.value))}
          />
        </label>
        <label className="field-label">
          Objectifs
          <textarea
            className="field mt-1 min-h-24 py-3"
            value={profile.goals.join(', ')}
            onChange={(event) => update('goals', splitList(event.target.value))}
          />
        </label>
      </section>

      <section id="profil-cuisine" className="app-panel scroll-mt-24 space-y-4 p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[8px] bg-leaf-100 text-leaf-700"><CookingPot aria-hidden className="h-5 w-5" /></div>
          <div>
            <p className="text-sm font-bold text-leaf-700">Cuisine & rythme</p>
            <h3 className="text-lg font-black text-stone-950">Ce que Sarah peut vraiment utiliser</h3>
            <p className="mt-1 text-sm leading-6 text-stone-600">Les recettes demandant un appareil indisponible restent de côté. Les idées de nouvel outil restent facultatives.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(profile.kitchenEquipment ?? []).map((equipment) => (
            <span key={equipment.id} className={`chip !min-h-10 !px-3 !text-xs ${equipment.enabled ? 'chip-active' : ''}`}>
              <button type="button" className="text-left" onClick={() => update('kitchenEquipment', (profile.kitchenEquipment ?? []).map((item) => item.id === equipment.id ? { ...item, enabled: !item.enabled } : item))} aria-pressed={equipment.enabled}>{equipment.label}</button>
              <button type="button" className="text-red-500" aria-label={`Supprimer ${equipment.label}`} onClick={() => update('kitchenEquipment', (profile.kitchenEquipment ?? []).filter((item) => item.id !== equipment.id))}><X aria-hidden className="h-3.5 w-3.5" /></button>
            </span>
          ))}
        </div>
        <form className="grid grid-cols-[1fr_auto] gap-2" onSubmit={(event) => {
          event.preventDefault();
          const label = newEquipment.trim();
          if (!label) return;
          const equipment: KitchenEquipment = { id: `equipment-${Date.now()}`, label, category: 'autre', enabled: true };
          update('kitchenEquipment', [...(profile.kitchenEquipment ?? []), equipment]);
          setNewEquipment('');
        }}>
          <input className="field !min-h-10" value={newEquipment} onChange={(event) => setNewEquipment(event.target.value)} placeholder="Ajouter un appareil" />
          <button type="submit" className="secondary-button !min-h-10 !px-3" aria-label="Ajouter l'appareil"><Plus aria-hidden className="h-4 w-4" /></button>
        </form>
        <div className="space-y-2 border-t border-leaf-100 pt-3">
          <p className="text-sm font-black text-stone-900">Fenêtres souples</p>
          {(profile.mealWindows ?? []).map((window) => (
            <div key={window.id} className="grid grid-cols-[1fr_4.5rem_4.5rem_auto] items-center gap-2 text-sm">
              <label className="flex min-w-0 items-center gap-2 font-semibold text-stone-700"><input type="checkbox" checked={window.enabled} onChange={(event) => update('mealWindows', (profile.mealWindows ?? []).map((item) => item.id === window.id ? { ...item, enabled: event.target.checked } : item))} />{window.label}</label>
              <input className="field !min-h-10 !px-2 text-center" type="time" value={window.start} onChange={(event) => update('mealWindows', (profile.mealWindows ?? []).map((item) => item.id === window.id ? { ...item, start: event.target.value } : item))} />
              <input className="field !min-h-10 !px-2 text-center" type="time" value={window.end} onChange={(event) => update('mealWindows', (profile.mealWindows ?? []).map((item) => item.id === window.id ? { ...item, end: event.target.value } : item))} />
              <span className="text-xs text-stone-500">min</span>
            </div>
          ))}
          <label className="grid grid-cols-[1fr_5rem] items-center gap-3 text-sm font-semibold text-stone-700">Temps entre repas<input className="field !min-h-10 !px-2 text-center" type="number" min="0" step="15" value={profile.minimumMealGapMinutes ?? 120} onChange={(event) => update('minimumMealGapMinutes', Math.max(0, Number(event.target.value) || 0))} /></label>
          <label className="chip justify-start"><input type="checkbox" checked={profile.gardenEnabled !== false} onChange={(event) => update('gardenEnabled', event.target.checked)} />Jardin gourmand visible</label>
        </div>
      </section>

      <section id="profil-lieu" className="app-panel scroll-mt-24 space-y-4 p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[8px] bg-clay-100 text-clay-600"><MapPin aria-hidden className="h-5 w-5" /></div>
          <div>
            <p className="text-sm font-bold text-clay-600">Ville et horaires</p>
            <h3 className="text-lg font-black text-stone-950">Adapter le rythme à ta journée</h3>
            <p className="mt-1 text-sm leading-6 text-stone-600">La ville et ses coordonnées servent à ajuster les suggestions à la lumière locale, jamais les repas déjà confirmés.</p>
          </div>
        </div>
        <label className="field-label">Ville ou zone<input className="field mt-1" value={profile.location?.label ?? ''} onChange={(event) => update('location', { label: event.target.value, latitude: profile.location?.latitude ?? 46.6, longitude: profile.location?.longitude ?? 2.4, timeZone: profile.location?.timeZone ?? 'Europe/Paris' })} placeholder="Ex. Lyon" /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="field-label">Latitude<input className="field mt-1" type="number" inputMode="decimal" step="0.0001" value={profile.location?.latitude ?? 46.6} onChange={(event) => update('location', { label: profile.location?.label ?? 'Ma ville', latitude: Number(event.target.value) || 0, longitude: profile.location?.longitude ?? 2.4, timeZone: profile.location?.timeZone ?? 'Europe/Paris' })} /></label>
          <label className="field-label">Longitude<input className="field mt-1" type="number" inputMode="decimal" step="0.0001" value={profile.location?.longitude ?? 2.4} onChange={(event) => update('location', { label: profile.location?.label ?? 'Ma ville', latitude: profile.location?.latitude ?? 46.6, longitude: Number(event.target.value) || 0, timeZone: profile.location?.timeZone ?? 'Europe/Paris' })} /></label>
        </div>
        <label className="field-label">Fuseau horaire<input className="field mt-1" value={profile.location?.timeZone ?? 'Europe/Paris'} onChange={(event) => update('location', { label: profile.location?.label ?? 'Ma ville', latitude: profile.location?.latitude ?? 46.6, longitude: profile.location?.longitude ?? 2.4, timeZone: event.target.value })} /></label>
      </section>

      <section id="profil-preferences" className="app-panel scroll-mt-24 space-y-4 p-4">
        <h3 className="text-lg font-black text-stone-950">Bio, local et préférences</h3>
        <div className="grid gap-2">
          <label className="chip justify-start">
            <input
              type="checkbox"
              checked={profile.preferences.organic}
              onChange={(event) => update('preferences', { ...profile.preferences, organic: event.target.checked })}
            />
            Bio recommandé
          </label>
          <label className="chip justify-start">
            <input
              type="checkbox"
              checked={profile.preferences.local}
              onChange={(event) => update('preferences', { ...profile.preferences, local: event.target.checked })}
            />
            Local recommandé
          </label>
          <label className="chip justify-start">
            <input
              type="checkbox"
              checked={profile.preferences.shortSupplyChain}
              onChange={(event) => update('preferences', { ...profile.preferences, shortSupplyChain: event.target.checked })}
            />
            Circuits courts
          </label>
          <label className="chip justify-start">
            <input
              type="checkbox"
              checked={profile.preferences.minimallyProcessed}
              onChange={(event) => update('preferences', { ...profile.preferences, minimallyProcessed: event.target.checked })}
            />
            Peu transformé
          </label>
        </div>

        <label className="field-label">
          Magasins favoris
          <input
            className="field mt-1"
            value={profile.favoriteStores.join(', ')}
            onChange={(event) => update('favoriteStores', splitList(event.target.value))}
          />
        </label>
      </section>

      <section className="app-panel space-y-3 p-4">
        <div>
          <p className="text-sm font-bold text-leaf-700">Sarah</p>
          <h3 className="text-lg font-black text-stone-950">Accès au microphone</h3>
          <p className="mt-1 text-sm leading-6 text-stone-600">Le micro est toujours coupé au départ et s’arrête dès que l’app passe en arrière-plan.</p>
        </div>
        <div className="grid gap-2" role="radiogroup" aria-label="Portée du microphone">
          <label className={`chip justify-start ${((profile.microphoneScope ?? 'repas') === 'repas') ? 'chip-active' : ''}`}>
            <input
              type="radio"
              name="microphoneScope"
              checked={(profile.microphoneScope ?? 'repas') === 'repas'}
              onChange={() => onUpdateProfile({ ...profile, microphoneScope: 'repas', microphoneScopeConfigured: true })}
            />
            Seulement pendant les repas
          </label>
          <label className={`chip justify-start ${profile.microphoneScope === 'application' ? 'chip-active' : ''}`}>
            <input
              type="radio"
              name="microphoneScope"
              checked={profile.microphoneScope === 'application'}
              onChange={() => onUpdateProfile({ ...profile, microphoneScope: 'application', microphoneScopeConfigured: true })}
            />
            Dans toute l’application
          </label>
        </div>
        <div className="space-y-3 border-t border-leaf-100 pt-3">
          <div>
            <p className="text-sm font-black text-stone-900">Voix de Sarah</p>
            <p className="mt-1 text-sm text-stone-600">Choisis une voix naturelle avec ElevenLabs, ou garde la voix française de l’iPhone pour une lecture hors ligne.</p>
          </div>
          <label className="field-label">Moteur de voix
            <select className="field mt-1" value={voicePreferences.provider} onChange={(event) => updateVoice({ provider: event.target.value as BasilVoicePreferences['provider'] })}>
              <option value="appareil">Voix de l’iPhone · hors ligne</option>
              <option value="elevenlabs">ElevenLabs · voix Sarah naturelle</option>
            </select>
          </label>
          {voicePreferences.provider === 'elevenlabs' ? (
            <>
              <p className="rounded-[8px] border border-leaf-100 bg-leaf-50 px-3 py-2 text-sm font-semibold text-leaf-800">{elevenLabsStatus}</p>
              <label className="field-label">Identifiant de voix ElevenLabs <span className="font-normal text-stone-500">facultatif</span>
                <input className="field mt-1" value={voicePreferences.elevenLabsVoiceId ?? ''} onChange={(event) => updateVoice({ elevenLabsVoiceId: event.target.value.trim() || undefined })} placeholder="Voix définie dans Netlify par défaut" />
              </label>
              <p className="text-xs leading-5 text-stone-500">La clé reste uniquement dans Netlify. Sans voix ici, Sarah utilise l’identifiant défini sur le serveur.</p>
            </>
          ) : (
            <label className="field-label">Voix
              <select className="field mt-1" value={voicePreferences.voiceURI ?? ''} onChange={(event) => updateVoice({ voiceURI: event.target.value || undefined })}>
                <option value="">Automatique · recommandée</option>
                {frenchVoices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
              </select>
            </label>
          )}
          <label className="field-label">Vitesse · {voicePreferences.rate.toFixed(2)}<input className="mt-2 w-full accent-leaf-700" type="range" min="0.75" max="1.15" step="0.05" value={voicePreferences.rate} onChange={(event) => updateVoice({ rate: Number(event.target.value) })} /></label>
          {voicePreferences.provider === 'appareil' ? <label className="field-label">Tonalité · {voicePreferences.pitch.toFixed(2)}<input className="mt-2 w-full accent-leaf-700" type="range" min="0.8" max="1.2" step="0.05" value={voicePreferences.pitch} onChange={(event) => updateVoice({ pitch: Number(event.target.value) })} /></label> : null}
          <button type="button" className="secondary-button w-full" onClick={() => void speakBasil('Bonjour, je suis Sarah. On cuisine tranquillement, une étape à la fois.', voicePreferences)}><Volume2 aria-hidden className="h-5 w-5" />Écouter Sarah</button>
        </div>
      </section>

      <StoreManager stores={stores} onSaveStore={onSaveStore} onDeleteStore={onDeleteStore} />

      {/* Durées par défaut DLC/DDM */}
      <section id="profil-stockage" className="app-panel scroll-mt-24 space-y-4 p-4">
        <h3 className="text-lg font-black text-stone-950">Durées par défaut des aliments</h3>
        <p className="text-sm leading-6 text-stone-600">
          Nombre de jours utilisé automatiquement pour estimer la date de péremption à l'ajout rapide.
        </p>
        <div className="grid gap-2">
          {([
            ['Fruits & légumes', 6],
            ['Frais', 7],
            ['Épicerie sèche', 365],
            ['Protéines', 7],
            ['Surgelé', 90],
            ['Autre', 14],
            ['Fromage', 10],
            ['Oeufs', 21],
            ['Pain', 4],
            ['Poisson', 2],
            ['Restes cuisinés', 3],
          ] as [string, number][]).map(([key, defaultVal]) => {
            const currentDays = profile.defaultExpirationDays ?? {} as DefaultExpirationDays;
            const val = (currentDays as unknown as Record<string, number>)[key] ?? defaultVal;
            return (
              <label key={key} className="grid grid-cols-[1fr_5rem] items-center gap-3 text-sm">
                <span className="font-semibold text-stone-700">{key}</span>
                <input
                  className="field !min-h-10 text-center"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={val}
                  onChange={(e) => {
                    const days = Number(e.target.value) || defaultVal;
                    update('defaultExpirationDays', {
                      ...(profile.defaultExpirationDays ?? {
                        'Fruits & légumes': 6, 'Frais': 7, 'Épicerie sèche': 365,
                        'Protéines': 7, 'Surgelé': 90, 'Autre': 14,
                      }),
                      [key]: days,
                    } as DefaultExpirationDays);
                  }}
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Unités personnalisées */}
      <section className="app-panel space-y-4 p-4">
        <h3 className="text-lg font-black text-stone-950">Unités disponibles</h3>
        <p className="text-sm leading-6 text-stone-600">
          Les 3 premières unités (pièce, kg, litre) sont les boutons rapides. Les autres apparaissent dans le menu déroulant.
        </p>
        <div className="flex flex-wrap gap-2">
          {(profile.customUnits ?? ['pièce', 'kg', 'g', 'litre', 'ml', 'paquet', 'boîte', 'bouteille', 'botte', 'tranche']).map((u, i) => (
            <span key={u} className="chip !min-h-9 !px-3 !text-xs">
              {u}
              {i >= 3 ? (
                <button
                  type="button"
                  className="ml-1 text-red-400"
                  aria-label={`Retirer ${u}`}
                  onClick={() => {
                    const units = [...(profile.customUnits ?? ['pièce', 'kg', 'g', 'litre', 'ml', 'paquet', 'boîte', 'bouteille', 'botte', 'tranche'])];
                    units.splice(i, 1);
                    update('customUnits', units);
                  }}
                >
                  <X aria-hidden className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
        <form
          className="grid grid-cols-[1fr_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const input = (e.currentTarget.elements.namedItem('newUnit') as HTMLInputElement);
            const val = input.value.trim();
            if (!val) return;
            const units = [...(profile.customUnits ?? ['pièce', 'kg', 'g', 'litre', 'ml', 'paquet', 'boîte', 'bouteille', 'botte', 'tranche'])];
            if (!units.includes(val)) { units.push(val); update('customUnits', units); }
            input.value = '';
          }}
        >
          <input className="field !min-h-10" name="newUnit" placeholder="Nouvelle unité" />
          <button type="submit" className="secondary-button !min-h-10 !px-3">
            <Plus aria-hidden className="h-4 w-4" />
          </button>
        </form>
      </section>

      <section className="app-panel space-y-4 p-4">
        <h3 className="text-lg font-black text-stone-950">Colocation</h3>
        <label className="field-label">
          Statut
          <select
            className="field mt-1"
            value={profile.roommateStatus}
            onChange={(event) => update('roommateStatus', event.target.value as UserProfile['roommateStatus'])}
          >
            <option>à définir</option>
            <option>seul</option>
            <option>partagé</option>
          </select>
        </label>
        <label className="field-label">
          Propriétaire par défaut
          <select className="field mt-1" value={profile.defaultOwner} onChange={(event) => update('defaultOwner', event.target.value as FoodOwner)}>
            <option>moi</option>
            <option>colocataire</option>
            <option>commun</option>
            <option>non défini</option>
          </select>
        </label>
      </section>

      <StorageLocationManager
        locations={locations}
        onAdd={onAddLocation}
        onRename={onRenameLocation}
        onToggleVisible={onToggleLocationVisible}
        onMove={onMoveLocation}
      />

      <section id="profil-donnees" className="app-panel scroll-mt-24 space-y-3 p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[8px] bg-leaf-100 text-leaf-700">
            <Cloud aria-hidden className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-lg font-black text-stone-950">Sauvegarde Supabase</h3>
            <p className={`mt-2 inline-flex rounded-[8px] border px-2 py-1 text-sm font-black ${syncTone}`}>{remoteSyncStatus}</p>
            <p className="mt-1 text-sm leading-6 text-stone-600">
              Les données restent locales en premier, puis sont copiées dans Supabase quand la connexion fonctionne.
            </p>
            <p className="mt-1 text-xs font-semibold text-stone-500">
              Dernière mise à jour locale : {new Date(lastUpdatedAt).toLocaleString('fr-FR')}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="secondary-button w-full"
          disabled={isSyncing}
          onClick={async () => {
            setIsSyncing(true);
            try {
              await onSyncNow();
            } finally {
              setIsSyncing(false);
            }
          }}
        >
          <RefreshCw aria-hidden className="h-5 w-5" />
          {isSyncing ? 'Synchronisation...' : 'Synchroniser maintenant'}
        </button>
        <button type="button" className="secondary-button w-full" disabled={isSyncing} onClick={() => setConfirmRemoteRestore(true)}>Restaurer la sauvegarde Supabase</button>
        <button type="button" className="secondary-button w-full" disabled={isSyncing} onClick={() => setConfirmKeepLocal(true)}>Sauvegarder les données de cet appareil</button>
        <button type="button" className="secondary-button w-full" onClick={onExportRecovery}>Exporter la dernière copie de sécurité</button>
      </section>

      <section className="app-panel space-y-3 p-4">
        <h3 className="text-lg font-black text-stone-950">Export / import JSON</h3>
        <p className="text-sm leading-6 text-stone-600">
          Utile pour sauvegarder, tester, ou migrer plus tard vers une app iPhone avec stockage local et IA embarquée.
        </p>
        <button type="button" className="secondary-button w-full" onClick={onExport}>
          <Download aria-hidden className="h-5 w-5" />
          Exporter mes données
        </button>
        <button type="button" className="secondary-button w-full" onClick={() => fileInputRef.current?.click()}>
          <Upload aria-hidden className="h-5 w-5" />
          Importer un JSON
        </button>
        <input
          ref={fileInputRef}
          className="hidden"
          type="file"
          accept="application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setPendingImport(file);
            event.currentTarget.value = '';
          }}
        />
        {importMessage ? <p className="text-sm font-bold text-leaf-700">{importMessage}</p> : null}
      </section>

      {confirmRemoteRestore ? <ConfirmDialog title="Restaurer depuis Supabase ?" message="Les données de cet appareil seront remplacées. Une copie locale de sécurité sera conservée ; exporte aussi un JSON avant de continuer." confirmLabel="Restaurer" destructive onCancel={() => setConfirmRemoteRestore(false)} onConfirm={() => { setConfirmRemoteRestore(false); void onRestoreRemote(); }} /> : null}
      {confirmKeepLocal ? <ConfirmDialog title="Remplacer la sauvegarde Supabase ?" message="Les données de cet appareil remplaceront la sauvegarde en ligne. Une copie de l’ancienne sauvegarde sera conservée sur cet appareil." confirmLabel="Remplacer" destructive onCancel={() => setConfirmKeepLocal(false)} onConfirm={() => { setConfirmKeepLocal(false); void onKeepLocal(); }} /> : null}

      {pendingImport ? (
        <ConfirmDialog
          title="Remplacer les données actuelles ?"
          message={`L’import de « ${pendingImport.name} » remplacera ton inventaire, tes courses, ton historique et tes préférences actuels.`}
          confirmLabel={isImporting ? 'Import en cours...' : 'Importer et remplacer'}
          destructive
          confirmDisabled={isImporting}
          onCancel={() => {
            if (!isImporting) setPendingImport(null);
          }}
          onConfirm={async () => {
            setIsImporting(true);
            try {
              await onImport(pendingImport);
              setImportMessage('Import réussi.');
              setPendingImport(null);
            } catch (error) {
              setImportMessage(error instanceof Error ? error.message : 'Import impossible.');
            } finally {
              setIsImporting(false);
            }
          }}
        />
      ) : null}

      <section className="app-panel space-y-3 p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[8px] bg-stone-100 text-stone-500">
            <Info aria-hidden className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-lg font-black text-stone-950">Informations techniques</h3>
          </div>
        </div>
        <div className="grid gap-2 text-sm text-stone-600">
          <div className="flex justify-between">
            <span className="font-bold text-stone-800">Version</span>
            <span>{__APP_VERSION__}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-bold text-stone-800">Date du build</span>
            <span>{new Date(__BUILD_DATE__).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-bold text-stone-800">Synchronisation</span>
            <span>{remoteSyncStatus}</span>
          </div>
        </div>
      </section>

      <section id="profil-google" className="app-panel scroll-mt-24 space-y-5 p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-plum-100 text-plum-400"><LogIn aria-hidden className="h-5 w-5" /></div>
          <div>
            <p className="text-sm font-bold text-plum-400">Compte</p>
            <h3 className="text-lg font-black text-stone-950">Connexion et synchro</h3>
            <p className="mt-1 text-sm leading-6 text-stone-600">Ton compte retrouve tes données sur tous tes appareils et active Sarah, la voix et le ticket par IA. L’agenda Google est une option séparée, plus bas.</p>
          </div>
        </div>

        {authEmail ? <p className="rounded-[8px] bg-leaf-50 px-3 py-2 text-sm font-semibold text-leaf-800">Connecté en tant que {authEmail}</p> : null}

        {!authEmail ? (
          <>
            <div className="space-y-2">
              <p className="text-sm font-bold text-stone-800">Se connecter par e-mail</p>
              <p className="text-xs leading-5 text-stone-600">Ton e-mail et ton mot de passe. Pas encore de mot de passe ? Reçois un lien une fois, puis crée ton mot de passe une fois connecté.</p>
              <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const email = data.get('email'); const password = data.get('password'); if (typeof email === 'string' && email.includes('@') && typeof password === 'string' && password) void onSignInPassword(email.trim(), password); }}>
                <input className="field" name="email" type="email" autoComplete="username" inputMode="email" placeholder="ton@email.fr" aria-label="Adresse e-mail" required />
                <PasswordField name="password" autoComplete="current-password" placeholder="Mot de passe" aria-label="Mot de passe" required />
                <button type="submit" className="primary-button">Se connecter</button>
              </form>
              <details className="text-sm text-stone-600">
                <summary className="cursor-pointer font-bold text-stone-700">Pas de mot de passe ? Recevoir un lien par e-mail</summary>
                <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); const email = new FormData(event.currentTarget).get('email'); if (typeof email === 'string' && email.includes('@')) void onSignInEmail(email.trim()); }}>
                  <input className="field min-w-0 flex-1" name="email" type="email" autoComplete="email" inputMode="email" placeholder="ton@email.fr" aria-label="Adresse e-mail pour recevoir un lien de connexion" required />
                  <button type="submit" className="secondary-button !px-4">Recevoir un lien</button>
                </form>
              </details>
            </div>

            {googleEnabled ? (
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <p className="text-sm font-bold text-stone-800">Se connecter avec Google</p>
                <p className="text-xs leading-5 text-stone-600">Te connecte à ton compte sans mot de passe. Cela ne connecte pas ton agenda : c’est une autorisation séparée, dans « Agenda Google » une fois connecté.</p>
                <button type="button" className="secondary-button w-full" onClick={() => void onSignInGoogle()}><LogIn aria-hidden className="h-5 w-5" />Se connecter avec Google</button>
              </div>
            ) : null}

            {/^(Lien|Connexion)/.test(remoteSyncStatus) ? <p role="status" className="text-sm font-semibold text-leaf-800">{remoteSyncStatus}</p> : null}
            <p className="text-xs leading-5 text-stone-500">L’agenda Google se connecte une fois ton compte ouvert.</p>
          </>
        ) : (
          <>
            <div className="space-y-2 border-t border-stone-200 pt-4">
              <p className="text-sm font-bold text-stone-800">Mot de passe</p>
              <p className="text-xs leading-5 text-stone-600">Pour te connecter avec ton e-mail, sans recevoir de lien. Au moins 8 caractères.</p>
              <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const password = new FormData(form).get('password'); if (typeof password === 'string' && password.length >= 8) void onSetPassword(password).then((ok) => { if (ok) form.reset(); }); }}>
                <PasswordField name="password" autoComplete="new-password" minLength={8} placeholder="Nouveau mot de passe" aria-label="Nouveau mot de passe" required />
                <button type="submit" className="secondary-button w-full">Enregistrer le mot de passe</button>
              </form>
            </div>

            <div className="space-y-2 border-t border-stone-200 pt-4">
              <p className="text-sm font-bold text-stone-800">Adresse e-mail</p>
              <p className="text-xs leading-5 text-stone-600">Ton identifiant de connexion. Un lien de confirmation part vers la nouvelle adresse : le changement ne prend effet qu’après ce clic.</p>
              <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const email = new FormData(form).get('email'); if (typeof email === 'string' && email.includes('@')) void onChangeEmail(email.trim()).then((ok) => { if (ok) form.reset(); }); }}>
                <input className="field" name="email" type="email" autoComplete="email" inputMode="email" placeholder="nouvel@email.fr" aria-label="Nouvelle adresse e-mail" required />
                <button type="submit" className="secondary-button w-full">Changer l’adresse e-mail</button>
              </form>
            </div>

            {/^Connexion/.test(remoteSyncStatus) ? <p role="status" className="text-sm font-semibold text-leaf-800">{remoteSyncStatus}</p> : null}

            <div className="space-y-2 border-t border-stone-200 pt-4">
              <p className="text-sm font-bold text-stone-800">Agenda Google</p>
              <p className="text-xs leading-5 text-stone-600">Optionnel. Autorise l’accès à ton agenda pour que Sarah y place tes repas et tes courses. Tu n’as pas besoin de te connecter avec Google pour cela.</p>
              <button type="button" className="secondary-button w-full" onClick={() => void onConnectCalendar()}><CalendarDays aria-hidden className="h-5 w-5" />{profile.calendar?.connectionState === 'connecté' ? 'Reconnecter Google Agenda' : 'Connecter Google Agenda'}</button>
              <button type="button" className="secondary-button w-full" onClick={() => void onSyncCalendar()} disabled={profile.calendar?.connectionState !== 'connecté'}><RefreshCw aria-hidden className="h-5 w-5" />Synchroniser les événements Sarah</button>
            </div>

            <div className="border-t border-stone-200 pt-4">
              <button type="button" className="text-sm font-bold text-stone-500 underline" onClick={() => void onSignOut()}><LogOut aria-hidden className="mr-1 inline h-4 w-4" />Se déconnecter</button>
            </div>
          </>
        )}

        <p className="text-xs font-semibold text-stone-500" aria-live="polite">{calendarSyncStatus}</p>
        <a className="text-sm font-bold text-stone-600 underline" href="https://notebooklm.google.com/" target="_blank" rel="noreferrer">Ouvrir Gemini Notebook<ExternalLink aria-hidden className="ml-1 inline h-3.5 w-3.5" /></a>
      </section>
    </>
  );
}
