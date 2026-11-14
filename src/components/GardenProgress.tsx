import { Flower2, Sprout } from 'lucide-react';
import type { GardenActivity } from '../types';
import { gardenBeds, gardenProgress, recentRhythmDays } from '../lib/garden';

interface GardenProgressProps {
  activities: GardenActivity[];
  compact?: boolean;
}

export function GardenProgress({ activities, compact = false }: GardenProgressProps) {
  const rhythmDays = recentRhythmDays(activities);

  return (
    <section className="garden-panel overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-leaf-700">Jardin gourmand</p>
          <h2 className="mt-1 text-xl font-black text-stone-950">Ça pousse à ton rythme.</h2>
        </div>
        <div className="grid h-10 w-10 place-items-center rounded-[8px] bg-leaf-100 text-leaf-700">
          <Flower2 aria-hidden className="h-5 w-5" />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1.5" aria-label="Rendez-vous honorés sur les sept derniers jours">
        {rhythmDays.map((day) => (
          <div key={day.key} className="text-center">
            <div className={`grid aspect-square place-items-center rounded-[8px] text-xs font-black ${day.active ? 'bg-leaf-600 text-white' : 'bg-oat-100 text-stone-400'}`}>
              {day.active ? <Sprout aria-hidden className="h-4 w-4" /> : '·'}
            </div>
            <span className="mt-1 block text-[0.65rem] font-bold text-stone-500">{day.label}</span>
          </div>
        ))}
      </div>

      {!compact ? (
        <div className="mt-4 grid grid-cols-1 gap-2">
          {gardenBeds.map((bed) => {
            const progress = gardenProgress(activities, bed.id);
            return (
              <div key={bed.id} className="flex items-center gap-3 rounded-[8px] border border-leaf-100 bg-white/90 px-3 py-2.5">
                <div className={`grid h-8 w-8 place-items-center rounded-[8px] ${bed.color}`}><Sprout aria-hidden className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black text-stone-900">{bed.label}</p>
                  <p className="truncate text-xs text-stone-500">{bed.description}</p>
                </div>
                <div className="flex gap-1" aria-label={`${progress} récoltes récentes`}>
                  {Array.from({ length: 4 }, (_, index) => <span key={index} className={`h-2.5 w-2.5 rounded-full ${index < progress ? 'bg-leaf-600' : 'bg-oat-200'}`} />)}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      <p className="mt-3 text-xs leading-5 text-stone-600">Aucun point ne disparaît. Les jours calmes laissent simplement le jardin se reposer.</p>
    </section>
  );
}
