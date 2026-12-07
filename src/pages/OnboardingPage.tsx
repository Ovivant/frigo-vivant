import { Leaf, Lock, Upload } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type { UserProfile } from '../types';

const splitList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export interface OnboardingAnswers {
  name: string;
  forbiddenFoods: string[];
  allergies: string[];
  favoriteStores: string[];
  preferences: UserProfile['preferences'];
}

interface OnboardingPageProps {
  onComplete: (answers: OnboardingAnswers) => void;
  onImport: (file: File) => Promise<void>;
}

const preferenceLabels: Array<[keyof UserProfile['preferences'], string]> = [
  ['organic', 'Bio'],
  ['local', 'Local'],
  ['shortSupplyChain', 'Circuits courts'],
  ['minimallyProcessed', 'Peu transformé'],
];

export function OnboardingPage({ onComplete, onImport }: OnboardingPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [forbidden, setForbidden] = useState('');
  const [allergies, setAllergies] = useState('');
  const [stores, setStores] = useState('');
  const [preferences, setPreferences] = useState<UserProfile['preferences']>({
    organic: false,
    local: false,
    shortSupplyChain: false,
    minimallyProcessed: false,
  });
  const [importMessage, setImportMessage] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onComplete({
      name: name.trim(),
      forbiddenFoods: splitList(forbidden),
      allergies: splitList(allergies),
      favoriteStores: splitList(stores),
      preferences,
    });
  };

  return (
    <div className="min-h-screen px-4 pb-10 pt-[calc(env(safe-area-inset-top)+1.5rem)] text-stone-800">
      <form className="mx-auto flex max-w-md flex-col gap-4" onSubmit={submit}>
        <section className="app-panel overflow-hidden">
          <div className="bg-leaf-600 px-4 py-6 text-white">
            <div className="mb-3 grid h-12 w-12 place-items-center rounded-[8px] bg-white/20">
              <Leaf aria-hidden className="h-6 w-6" />
            </div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] opacity-90">Bienvenue dans Frigo Vivant</p>
            <h1 className="mt-1 text-2xl font-black leading-tight">Faisons connaissance.</h1>
            <p className="mt-2 text-sm leading-6 text-leaf-50">
              Quatre questions pour adapter les idées de repas et la liste de courses. Tout est facultatif et modifiable ensuite dans
              Profil.
            </p>
          </div>
          <p className="flex items-start gap-2 p-4 text-sm leading-6 text-stone-600">
            <Lock aria-hidden className="mt-1 h-4 w-4 shrink-0 text-leaf-700" />
            Tes réponses restent sur cet appareil. Tu pourras créer un compte plus tard, dans Profil, pour les retrouver sur un autre téléphone.
          </p>
        </section>

        <section className="app-panel space-y-4 p-4">
          <label className="field-label">
            Ton prénom
            <input
              className="field mt-1"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="given-name"
              placeholder="Ex. Camille"
            />
          </label>

          <label className="field-label">
            Aliments que tu ne manges pas
            <input
              className="field mt-1"
              value={forbidden}
              onChange={(event) => setForbidden(event.target.value)}
              placeholder="Ex. porc, bœuf, avoine"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">Sépare-les par des virgules. Ils seront écartés des suggestions.</span>
          </label>

          <label className="field-label">
            Allergies ou intolérances
            <input
              className="field mt-1"
              value={allergies}
              onChange={(event) => setAllergies(event.target.value)}
              placeholder="Ex. arachide, fruits à coque, lactose"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">Signalées en alerte sur les aliments et jamais proposées.</span>
          </label>

          <label className="field-label">
            Tes magasins habituels
            <input
              className="field mt-1"
              value={stores}
              onChange={(event) => setStores(event.target.value)}
              placeholder="Ex. Biocoop, marché du samedi, AMAP"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">Tu pourras ajouter leurs horaires dans Courses.</span>
          </label>

          <fieldset>
            <legend className="field-label">Ce que tu privilégies (facultatif)</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {preferenceLabels.map(([key, label]) => (
                <label key={key} className={`chip ${preferences[key] ? 'chip-active' : ''}`}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={preferences[key]}
                    onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.checked }))}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <button type="submit" className="primary-button w-full">
          Commencer avec un frigo vide
        </button>

        <section className="space-y-2 text-center">
          <button type="button" className="text-sm font-bold text-leaf-700 underline-offset-4 hover:underline" onClick={() => fileInputRef.current?.click()}>
            <Upload aria-hidden className="mr-1 inline h-4 w-4" />
            J’ai déjà une sauvegarde Frigo Vivant
          </button>
          <input
            ref={fileInputRef}
            className="hidden"
            type="file"
            accept="application/json"
            onChange={async (event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              try {
                await onImport(file);
              } catch (error) {
                setImportMessage(error instanceof Error ? error.message : 'Import impossible.');
              } finally {
                input.value = '';
              }
            }}
          />
          {importMessage ? <p className="text-sm font-bold text-red-700">{importMessage}</p> : null}
        </section>
      </form>
    </div>
  );
}
