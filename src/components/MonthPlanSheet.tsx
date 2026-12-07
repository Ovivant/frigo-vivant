import { CalendarCheck2, Clock3, Pencil, Plus, Save, Shuffle, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { newId } from '../lib/format';
import type { MonthPlanDraft } from '../lib/monthPlanner';
import type { MealPlanItem, MealSlotId } from '../types';

export interface MonthPlanOption {
  title: string;
  recipeId?: string;
  foodItemIds?: string[];
}

interface MonthPlanSheetProps {
  draft: MonthPlanDraft;
  options: MonthPlanOption[];
  onChange: (draft: MonthPlanDraft) => void;
  onClose: () => void;
  onConfirm: () => void;
  isPublishing?: boolean;
}

interface MealEditorState {
  id?: string;
  title: string;
  plannedFor: string;
  mealType: MealSlotId;
  servings: number;
  time: string;
  notes: string;
  recipeId?: string;
  foodItemIds: string[];
}

const dateLabel = (date: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`));
const timeLabel = (value?: string) => value ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : 'soir';
const inputTime = (value?: string) => value ? `${String(new Date(value).getHours()).padStart(2, '0')}:${String(new Date(value).getMinutes()).padStart(2, '0')}` : '19:30';

export function MonthPlanSheet({ draft, options, onChange, onClose, onConfirm, isPublishing = false }: MonthPlanSheetProps) {
  const [editor, setEditor] = useState<MealEditorState | null>(null);
  const sortedItems = [...draft.items].sort((a, b) => (a.scheduledStart ?? a.plannedFor).localeCompare(b.scheduledStart ?? b.plannedFor));
  const uniqueOptions = options.filter((option, index, list) => list.findIndex((candidate) => candidate.title.toLocaleLowerCase('fr-FR') === option.title.toLocaleLowerCase('fr-FR')) === index).slice(0, 8);

  const openEditor = (item: MealPlanItem) => setEditor({
    id: item.id,
    title: item.title,
    plannedFor: item.plannedFor,
    mealType: item.mealType,
    servings: item.servings ?? 1,
    time: inputTime(item.scheduledStart),
    notes: item.notes,
    recipeId: item.recipeId,
    foodItemIds: item.foodItemIds,
  });

  const addMeal = () => {
    const nextDate = sortedItems.at(-1)?.plannedFor ?? draft.startsAt;
    setEditor({ title: '', plannedFor: nextDate, mealType: 'dîner', servings: 1, time: '19:30', notes: 'Repas ajouté manuellement dans le brouillon.', foodItemIds: [] });
  };

  const saveMeal = () => {
    if (!editor?.title.trim()) return;
    const start = new Date(`${editor.plannedFor}T${editor.time}:00`);
    const end = new Date(start.getTime() + 40 * 60_000);
    const previous = editor.id ? draft.items.find((item) => item.id === editor.id) : undefined;
    const item: MealPlanItem = {
      id: editor.id ?? newId('month-meal'),
      title: editor.title.trim(),
      plannedFor: editor.plannedFor,
      mealType: editor.mealType,
      servings: Math.max(1, editor.servings),
      notes: editor.notes.trim() || 'Repas personnalisé dans le brouillon.',
      recipeId: editor.recipeId,
      foodItemIds: editor.foodItemIds,
      source: editor.recipeId ? 'recette' : 'suggestion',
      scheduledStart: start.toISOString(),
      scheduledEnd: end.toISOString(),
    };
    const items = previous ? draft.items.map((candidate) => candidate.id === item.id ? item : candidate) : [...draft.items, item];
    onChange({ ...draft, items });
    setEditor(null);
  };

  const deleteMeal = () => {
    if (!editor?.id) return;
    onChange({ ...draft, items: draft.items.filter((item) => item.id !== editor.id) });
    setEditor(null);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/40 p-3 sm:items-center" onClick={onClose}>
      <section className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[8px] bg-white shadow-xl" role="dialog" aria-modal="true" aria-labelledby="month-plan-title" onClick={(event) => event.stopPropagation()}>
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-leaf-100 bg-white p-5">
          <div><p className="text-sm font-bold text-leaf-700">Brouillon modifiable</p><h2 id="month-plan-title" className="mt-1 text-xl font-black text-stone-950">{draft.label}</h2></div>
          <button type="button" className="icon-button !h-10 !w-10" onClick={onClose} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button>
        </header>
        <div className="space-y-4 p-5">
          <p className="text-sm leading-6 text-stone-600">{draft.explanation}</p>
          <div className="rounded-[8px] border border-leaf-100 bg-leaf-50 p-3 text-sm leading-6 text-leaf-800">Modifie chaque repas avant validation. Rien n’est envoyé à Google Agenda tant que tu n’as pas validé le mois.</div>
          <button type="button" className="secondary-button w-full" onClick={addMeal}><Plus aria-hidden className="h-5 w-5" />Ajouter un repas</button>
          <div className="space-y-2">
            {sortedItems.map((item) => (
              <article key={item.id} className="rounded-[8px] border border-leaf-100 p-3">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openEditor(item)}>
                    <p className="text-xs font-bold text-clay-500">{dateLabel(item.plannedFor)}</p>
                    <h3 className="mt-1 font-black text-stone-950">{item.title}</h3>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-stone-600"><Clock3 aria-hidden className="h-3.5 w-3.5" />{timeLabel(item.scheduledStart)} · {item.servings ?? 1} portion{(item.servings ?? 1) > 1 ? 's' : ''}</span>
                  </button>
                  <button type="button" className="icon-button !h-10 !w-10 !border-stone-200" onClick={() => openEditor(item)} aria-label={`Modifier ${item.title}`}><Pencil aria-hidden className="h-4 w-4" /></button>
                </div>
              </article>
            ))}
            {!sortedItems.length ? <p className="rounded-[8px] bg-oat-50 p-4 text-center text-sm text-stone-600">Le brouillon est vide. Ajoute un repas pour commencer.</p> : null}
          </div>
        </div>
        <footer className="sticky bottom-0 z-10 border-t border-leaf-100 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button type="button" className="primary-button w-full" disabled={isPublishing || !draft.items.length} onClick={onConfirm}><CalendarCheck2 aria-hidden className="h-5 w-5" />{isPublishing ? 'Validation...' : `Valider ${draft.items.length} repas`}</button>
        </footer>
      </section>

      {editor ? (
        <div className="fixed inset-0 z-[70] flex items-end bg-black/45 p-3 sm:items-center" onClick={() => setEditor(null)}>
          <section className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[8px] bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="meal-editor-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-leaf-700">Repas du brouillon</p><h3 id="meal-editor-title" className="text-xl font-black text-stone-950">{editor.id ? 'Modifier le repas' : 'Ajouter un repas'}</h3></div><button type="button" className="icon-button !h-10 !w-10" onClick={() => setEditor(null)} aria-label="Fermer"><X aria-hidden className="h-5 w-5" /></button></div>

            {uniqueOptions.length ? <div className="mt-4"><p className="flex items-center gap-2 text-sm font-black text-stone-800"><Shuffle aria-hidden className="h-4 w-4 text-clay-500" />Autres propositions</p><div className="mt-2 flex gap-2 overflow-x-auto pb-1">{uniqueOptions.map((option) => <button key={`${option.recipeId ?? 'idea'}-${option.title}`} type="button" className="chip shrink-0 !min-h-10 !max-w-60 !px-3 !text-xs" onClick={() => setEditor((current) => current ? { ...current, title: option.title, recipeId: option.recipeId, foodItemIds: option.foodItemIds ?? [] } : current)}>{option.title}</button>)}</div></div> : null}

            <div className="mt-4 grid gap-3">
              <label className="field-label">Nom du plat<input className="field mt-1" value={editor.title} onChange={(event) => setEditor({ ...editor, title: event.target.value, recipeId: undefined, foodItemIds: [] })} placeholder="Ex. gratin de courgettes" /></label>
              <div className="grid grid-cols-2 gap-2"><label className="field-label">Date<input className="field mt-1" type="date" value={editor.plannedFor} onChange={(event) => setEditor({ ...editor, plannedFor: event.target.value })} /></label><label className="field-label">Heure<input className="field mt-1" type="time" value={editor.time} onChange={(event) => setEditor({ ...editor, time: event.target.value })} /></label></div>
              <div className="grid grid-cols-2 gap-2"><label className="field-label">Moment<select className="field mt-1" value={editor.mealType} onChange={(event) => setEditor({ ...editor, mealType: event.target.value as MealSlotId })}><option value="petit-déjeuner">Petit-déjeuner</option><option value="déjeuner">Déjeuner</option><option value="collation">Collation</option><option value="dîner">Dîner</option></select></label><label className="field-label">Portions<input className="field mt-1" type="number" min="1" value={editor.servings} onChange={(event) => setEditor({ ...editor, servings: Math.max(1, Number(event.target.value) || 1) })} /></label></div>
              <label className="field-label">Note<textarea className="field mt-1 min-h-20 py-3" value={editor.notes} onChange={(event) => setEditor({ ...editor, notes: event.target.value })} /></label>
            </div>
            <button type="button" className="primary-button mt-5 w-full" onClick={saveMeal} disabled={!editor.title.trim()}><Save aria-hidden className="h-5 w-5" />Enregistrer ce repas</button>
            {editor.id ? <button type="button" className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 text-sm font-black text-red-700" onClick={deleteMeal}><Trash2 aria-hidden className="h-4 w-4" />Supprimer ce repas</button> : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
