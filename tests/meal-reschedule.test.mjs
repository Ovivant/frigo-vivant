import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const load = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.json': 'json' } });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
};
const { mealDateState, daysFromToday, nextFreeMealDate, describeMealDate } = await load('src/lib/mealReschedule.ts');
const { defaultProfile } = await load('src/data/defaultData.ts');

const now = new Date('2026-11-16T10:00:00');
const meal = (overrides) => ({
  id: overrides.id ?? 'm1',
  mealType: 'déjeuner',
  title: 'Gratin',
  plannedFor: '2026-11-16',
  foodItemIds: [],
  notes: '',
  ...overrides,
});

test('un repas daté d hier est marqué passé, aujourd hui est distingué', () => {
  assert.equal(mealDateState('2026-11-15', now), 'passé');
  assert.equal(mealDateState('2026-11-16', now), "aujourd'hui");
  assert.equal(mealDateState('2026-11-17', now), 'à venir');
  assert.equal(daysFromToday('2026-11-19', now), 3);
});

test('les dates sont décrites en langage courant', () => {
  assert.equal(describeMealDate('2026-11-16', now), "aujourd'hui");
  assert.equal(describeMealDate('2026-11-17', now), 'demain');
  assert.equal(describeMealDate('2026-11-15', now), 'hier');
  assert.equal(describeMealDate('2026-11-13', now), 'il y a 3 jours');
});

test('le report saute les créneaux déjà pris et ne propose jamais une date passée', () => {
  const plan = [
    meal({ id: 'x', plannedFor: '2026-11-16' }),
    meal({ id: 'y', plannedFor: '2026-11-17' }),
  ];
  const date = nextFreeMealDate({ mealPlan: plan, profile: defaultProfile, now, ignoreId: 'z', slot: 'déjeuner' });
  assert.equal(date, '2026-11-18');
  // Le repas déjà prévu aujourd hui peut rester aujourd hui.
  assert.equal(nextFreeMealDate({ mealPlan: plan, profile: defaultProfile, now, ignoreId: 'x', slot: 'déjeuner' }), '2026-11-16');
});

test('le créneau du jour déjà terminé renvoie à demain', () => {
  const evening = new Date('2026-11-16T22:30:00');
  const date = nextFreeMealDate({ mealPlan: [], profile: defaultProfile, now: evening, ignoreId: 'z', slot: 'dîner' });
  assert.equal(date, '2026-11-17');
});

test('un rendez-vous Google sur le créneau fait sauter la journée', () => {
  const busy = [{ start: '2026-11-16T00:00:00.000Z', end: '2026-11-16T23:00:00.000Z' }];
  const date = nextFreeMealDate({ mealPlan: [], profile: defaultProfile, now, ignoreId: 'z', slot: 'déjeuner', busy });
  assert.equal(date, '2026-11-17');
});

test('sans créneau trouvé, le report renvoie null', () => {
  const plan = Array.from({ length: 22 }, (_, index) => {
    const day = new Date(now);
    day.setDate(day.getDate() + index);
    return meal({ id: `b${index}`, plannedFor: day.toISOString().slice(0, 10) });
  });
  const date = nextFreeMealDate({ mealPlan: plan, profile: defaultProfile, now, ignoreId: 'autre', slot: 'déjeuner', horizonDays: 21 });
  assert.equal(date, null);
});
