import { ChefHat, Gift, Sparkles } from 'lucide-react';
import type { AppProgress } from '../lib/progression';

export function ProgressSummary({ progress }: { progress: AppProgress }) {
  return (
    <section className="app-panel overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-clay-500">Niveau {progress.level}</p>
          <h2 className="mt-1 text-xl font-black text-stone-950">{progress.levelName}</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-[8px] bg-oat-100 px-2 py-1 text-sm font-black text-clay-600"><Sparkles aria-hidden className="h-4 w-4" />{progress.xp} XP</span>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-stone-100" aria-label={`${progress.levelXp} XP sur ${progress.nextLevelXp} avant le niveau suivant`}>
        <div className="h-full rounded-full bg-leaf-600" style={{ width: `${progress.progressPercent}%` }} />
      </div>
      <p className="mt-2 text-xs font-semibold text-stone-500">Encore {progress.nextLevelXp - progress.levelXp} XP avant le prochain niveau.</p>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-[8px] bg-leaf-50 p-2"><strong className="block text-lg text-stone-950">{progress.appSessions}</strong><span className="text-xs text-stone-600">visites</span></div>
        <div className="rounded-[8px] bg-oat-50 p-2"><ChefHat aria-hidden className="mx-auto h-4 w-4 text-clay-500" /><strong className="block text-lg text-stone-950">{progress.completedMeals}</strong><span className="text-xs text-stone-600">repas</span></div>
        <div className="rounded-[8px] bg-pink-50 p-2"><Gift aria-hidden className="mx-auto h-4 w-4 text-pink-700" /><strong className="block text-lg text-stone-950">{progress.surpriseDiscoveries}</strong><span className="text-xs text-stone-600">surprises</span></div>
      </div>
    </section>
  );
}
