import { useState, type ReactNode } from 'react';
import { Clock3, Leaf, Sparkles, UserRound, X } from 'lucide-react';
import { BottomNav } from './BottomNav';
import type { AppView, FoodItem } from '../types';
import type { AppProgress } from '../lib/progression';
import { daysUntil } from '../lib/date';

interface LayoutProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  shoppingCount: number;
  onOpenProfile: () => void;
  expiringFood?: FoodItem;
  progress: AppProgress;
  children: ReactNode;
}

const viewTitles: Record<AppView, string> = {
  home: 'Aujourd’hui',
  inventory: 'Inventaire',
  meals: 'Repas',
  shopping: 'Courses',
  recipes: 'Recettes',
  profile: 'Profil',
};

export function Layout({ activeView, onChangeView, shoppingCount, onOpenProfile, expiringFood, progress, children }: LayoutProps) {
  const [expiryHiddenForSession, setExpiryHiddenForSession] = useState(() => typeof window !== 'undefined' && window.sessionStorage.getItem('basil:hide-expiry-banner') === '1');
  const expiryDays = expiringFood ? daysUntil(expiringFood.expirationDate) : null;
  return (
    <div className="min-h-dvh pb-28 text-stone-800">
      <header className="sticky top-0 z-30 border-b border-leaf-100/80 bg-oat-50/95 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between pb-2.5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-[8px] bg-leaf-100 text-leaf-700">
              <Leaf aria-hidden className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-clay-500">Frigo Vivant</p>
              <h1 className="text-lg font-black text-stone-900">{viewTitles[activeView]}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex min-h-9 items-center gap-1 rounded-[8px] bg-leaf-100 px-2 text-xs font-black text-leaf-800"><Sparkles aria-hidden className="h-3.5 w-3.5" />Niv. {progress.level} · {progress.xp} XP</span>
            <button type="button" className="icon-button !h-10 !w-10" onClick={onOpenProfile} aria-label="Ouvrir le profil">
              <UserRound aria-hidden className="h-5 w-5" />
            </button>
          </div>
        </div>
        {expiringFood && !expiryHiddenForSession ? (
          <div className="mx-auto mb-2 flex min-h-9 w-full max-w-md items-center rounded-[8px] bg-orange-100 text-xs font-bold text-orange-950">
            <button type="button" className="flex min-h-9 min-w-0 flex-1 items-center justify-between gap-3 px-3 text-left" onClick={() => onChangeView('inventory')}>
              <span className="min-w-0 truncate"><Clock3 aria-hidden className="mr-1 inline h-4 w-4" />{expiringFood.name}</span>
              <span className="shrink-0">{expiryDays !== null && expiryDays <= 0 ? 'à utiliser aujourd’hui' : `${expiryDays} j restant${expiryDays === 1 ? '' : 's'}`}</span>
            </button>
            <button type="button" className="grid h-9 w-10 shrink-0 place-items-center border-l border-orange-200" aria-label="Masquer cette alerte pour la session" onClick={() => {
              window.sessionStorage.setItem('basil:hide-expiry-banner', '1');
              setExpiryHiddenForSession(true);
            }}><X aria-hidden className="h-4 w-4" /></button>
          </div>
        ) : null}
      </header>
      <main className="mx-auto flex max-w-md flex-col gap-3 px-3 py-3">{children}</main>
      <BottomNav activeView={activeView} onChange={onChangeView} shoppingCount={shoppingCount} />
    </div>
  );
}
