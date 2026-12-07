import { CalendarDays, ExternalLink, Leaf, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { getGoogleCalendarAgenda, type CalendarAgendaEvent } from '../lib/googleCalendar';

const dayKey = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

const dayLabel = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
};

const timeLabel = (event: CalendarAgendaEvent) => {
  if (event.allDay) return 'Toute la journée';
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (Number.isNaN(start.getTime())) return '';
  const format = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return Number.isNaN(end.getTime()) ? format.format(start) : `${format.format(start)} – ${format.format(end)}`;
};

const groupByDay = (events: CalendarAgendaEvent[]) => {
  const groups: Array<{ key: string; label: string; events: CalendarAgendaEvent[] }> = [];
  for (const event of events) {
    const key = dayKey(event.start);
    if (!key) continue;
    let group = groups.find((entry) => entry.key === key);
    if (!group) {
      group = { key, label: dayLabel(event.start), events: [] };
      groups.push(group);
    }
    group.events.push(event);
  }
  return groups;
};

interface GoogleAgendaProps {
  connected: boolean;
  onConnect: () => void;
}

/** Vue agenda en lecture seule : rendez-vous Google et repas Sarah, sur deux semaines. */
export function GoogleAgenda({ connected, onConnect }: GoogleAgendaProps) {
  const [events, setEvents] = useState<CalendarAgendaEvent[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setStatus('');
    try {
      const result = await getGoogleCalendarAgenda(14);
      setEvents(result.events);
      if (!result.events.length) setStatus('Aucun rendez-vous dans les 14 prochains jours.');
    } catch (error) {
      setEvents([]);
      setStatus(error instanceof Error ? error.message : 'Agenda Google indisponible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (connected) void load();
    else {
      setEvents([]);
      setStatus('');
    }
  }, [connected, load]);

  const groups = groupByDay(events);

  return (
    <section className="app-panel space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] bg-leaf-50 text-leaf-700">
            <CalendarDays aria-hidden className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-leaf-700">Agenda Google</p>
            <h3 className="text-lg font-black text-stone-950">Tes 14 prochains jours</h3>
          </div>
        </div>
        {connected ? (
          <button type="button" className="icon-button !h-10 !w-10 !border-stone-200 !text-stone-500" onClick={() => void load()} aria-label="Actualiser l’agenda Google" disabled={loading}>
            <RefreshCw aria-hidden className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        ) : null}
      </div>

      {!connected ? (
        <>
          <p className="text-sm leading-6 text-stone-600">
            Connecte ton agenda Google pour voir ici tes rendez-vous et les repas préparés par Sarah, au même endroit.
          </p>
          <button type="button" className="secondary-button w-full" onClick={onConnect}>
            <CalendarDays aria-hidden className="h-5 w-5" />
            Connecter Google Agenda
          </button>
        </>
      ) : (
        <>
          {status ? <p className="text-sm font-semibold text-stone-600">{status}</p> : null}
          {groups.length ? (
            <div className="space-y-3">
              {groups.map((group) => (
                <div key={group.key}>
                  <p className="text-sm font-bold text-leaf-700 first-letter:uppercase">{group.label}</p>
                  <div className="mt-2 space-y-2">
                    {group.events.map((event) => (
                      <div key={event.id} className="flex items-start gap-3 rounded-[8px] border border-stone-200 bg-white p-3">
                        <span className="w-24 shrink-0 text-sm font-bold text-stone-500">{timeLabel(event)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-black text-stone-950">{event.title}</p>
                          {event.location ? <p className="truncate text-xs text-stone-500">{event.location}</p> : null}
                          {event.isSarah ? (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-[8px] bg-leaf-50 px-2 py-0.5 text-xs font-bold text-leaf-700">
                              <Leaf aria-hidden className="h-3 w-3" />
                              Sarah
                            </span>
                          ) : null}
                        </div>
                        {event.htmlLink ? (
                          <a className="icon-button !h-8 !w-8 !border-stone-200 !text-stone-500" href={event.htmlLink} target="_blank" rel="noreferrer" aria-label={`Ouvrir ${event.title} dans Google Agenda`}>
                            <ExternalLink aria-hidden className="h-4 w-4" />
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          <a className="flex items-center justify-center gap-2 text-sm font-bold text-leaf-700" href="https://calendar.google.com" target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden className="h-4 w-4" />
            Ouvrir Google Agenda
          </a>
        </>
      )}
    </section>
  );
}
