import { Brain, Sparkles } from 'lucide-react';
import { memorySummary } from '../lib/behavior';
import type { PreferenceMemory } from '../types';

export function CulinaryMemory({ memory, compact = false }: { memory: PreferenceMemory; compact?: boolean }) {
  const summary = memorySummary(memory);

  return (
    <section className="app-panel space-y-3 p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-plum-100 text-plum-400"><Brain aria-hidden className="h-5 w-5" /></div>
        <div>
          <p className="text-sm font-bold text-plum-400">Avec Sarah</p>
          <h3 className="text-lg font-black text-stone-950">Mémoire culinaire locale</h3>
        </div>
      </div>
      {!compact ? <p className="text-sm leading-6 text-stone-600">L’app apprend des repas cuisinés et refusés. Elle garde aussi une suggestion plus créative pour éviter la routine.</p> : null}
      <div className="grid gap-2 text-sm text-stone-700">
        <p><span className="font-black text-stone-900">Ingrédients appréciés :</span> {summary.likedIngredients.join(', ') || 'encore à apprendre'}</p>
        <p><span className="font-black text-stone-900">À éviter naturellement :</span> {summary.dislikedIngredients.join(', ') || 'rien pour le moment'}</p>
        <p><span className="font-black text-stone-900">Récemment cuisiné :</span> {summary.recentTitles.join(', ') || 'aucun historique récent'}</p>
      </div>
      <p className="flex items-center gap-2 text-xs font-semibold text-stone-500"><Sparkles aria-hidden className="h-3.5 w-3.5 text-clay-500" />Cette mémoire reste sur ton compte Sarah.</p>
    </section>
  );
}
