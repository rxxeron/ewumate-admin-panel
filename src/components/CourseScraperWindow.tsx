import { useEffect, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';

// app_config key read by the Azure timer (05:00 and 17:00 Dhaka). The course
// scraper runs automatically only when enabled and today (Dhaka date) is
// between start_date and end_date, inclusive. Anything else: no automatic runs.
const KEY = 'course_scraper_window';

interface ScraperWindow {
  enabled: boolean;
  start_date: string;
  end_date: string;
}

const EMPTY: ScraperWindow = { enabled: false, start_date: '', end_date: '' };

function dhakaToday(): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
}

// Milliseconds until the next Dhaka midnight (Dhaka is UTC+6, no DST).
function msToDhakaMidnight(): number {
  const dhakaNow = Date.now() + 6 * 3600_000;
  const dayMs = 24 * 3600_000;
  return dayMs - (dhakaNow % dayMs) + 1000;
}

// The current Dhaka date, kept current across midnight and when the tab comes back.
function useDhakaToday(): string {
  const [today, setToday] = useState(dhakaToday);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => setToday(dhakaToday());
    const arm = () => {
      timer = setTimeout(() => {
        refresh();
        arm();
      }, msToDhakaMidnight());
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    arm();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return today;
}

function changedAtOf(value: unknown): string | null {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const c = (v as Record<string, unknown>).changed_at;
  return typeof c === 'string' ? c : null;
}

function parse(value: unknown): ScraperWindow {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return EMPTY;
    }
  }
  if (!v || typeof v !== 'object') return EMPTY;
  const o = v as Record<string, unknown>;
  return {
    enabled: o.enabled === true,
    start_date: typeof o.start_date === 'string' ? o.start_date : '',
    end_date: typeof o.end_date === 'string' ? o.end_date : '',
  };
}

export default function CourseScraperWindow() {
  const [saved, setSaved] = useState<ScraperWindow | null>(null);
  const [draft, setDraft] = useState<ScraperWindow>(EMPTY);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // changed_at of the row this editor loaded, to catch another admin's save.
  const [loadedChangedAt, setLoadedChangedAt] = useState<string | null>(null);
  const [loadedExists, setLoadedExists] = useState(false);
  const today = useDhakaToday();

  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase.from('app_config').select('value').eq('key', KEY).maybeSingle();
      if (error) {
        setLoadError(error.message);
        return;
      }
      const w = parse(data?.value);
      setSaved(w);
      setDraft(w);
      setLoadedChangedAt(changedAtOf(data?.value));
      setLoadedExists(data != null);
    };
    load().catch((e: unknown) => setLoadError((e as Error).message));
  }, []);

  const datesValid = !!draft.start_date && !!draft.end_date && draft.start_date <= draft.end_date;
  const isActiveNow = (w: ScraperWindow | null) =>
    !!w && w.enabled && !!w.start_date && !!w.end_date && w.start_date <= today && today <= w.end_date;
  const activeNow = isActiveNow(saved);
  // This shows the saved window; the backend timer applies it on its 05:00 and 17:00 runs.
  let statusText = 'Off: automatic runs not allowed';
  if (activeNow) statusText = `Window open today (${today})`;
  else if (saved?.enabled) statusText = `Window ${saved.start_date} to ${saved.end_date}; closed today (${today})`;

  const dirty = saved !== null && JSON.stringify(saved) !== JSON.stringify(draft);

  const handleSave = async () => {
    if (draft.enabled && !datesValid) {
      toast.error('Pick a start date on or before the end date.');
      return;
    }
    setSaving(true);
    try {
      // Write only if the row is still the one this card loaded (same
      // changed_at), checked by the database in the same statement, so another
      // admin's save (for example turning the window off) is never silently
      // overwritten.
      const changedAt = new Date().toISOString();
      const value = { ...draft, changed_at: changedAt };
      let written = false;
      if (!loadedExists) {
        // No row yet: insert. A row created meanwhile makes this fail on the key.
        const { error } = await supabase.from('app_config').insert({ key: KEY, value });
        if (error && error.code !== '23505') {
          toast.error('Could not save the scraper window: ' + error.message);
          return;
        }
        written = !error;
      } else {
        let q = supabase.from('app_config').update({ value }).eq('key', KEY);
        q = loadedChangedAt === null ? q.is('value->>changed_at', null) : q.eq('value->>changed_at', loadedChangedAt);
        const { data, error } = await q.select('key');
        if (error) {
          toast.error('Could not save the scraper window: ' + error.message);
          return;
        }
        written = (data?.length ?? 0) > 0;
      }
      if (!written) {
        const current = await supabase.from('app_config').select('value').eq('key', KEY).maybeSingle();
        if (!current.error) {
          const w = parse(current.data?.value);
          setSaved(w);
          setDraft(w);
          setLoadedChangedAt(changedAtOf(current.data?.value));
          setLoadedExists(current.data != null);
        }
        toast.error('Someone else changed the scraper window. Their version is shown now; review it and save again.');
        return;
      }
      setSaved(draft);
      setLoadedChangedAt(changedAt);
      setLoadedExists(true);
      toast.success('Course scraper window saved');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full bg-background border border-slate-100 dark:border-border rounded-xl px-4 py-3 text-sm font-bold text-foreground disabled:opacity-50';

  return (
    <div className="bg-card rounded-3xl p-8 shadow-sm border border-border transition-colors">
      <div className="flex items-center justify-between gap-3 mb-6 flex-wrap">
        <div className="flex items-center gap-3">
          <CalendarClock className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-bold text-foreground">Automatic Course Scraper Window</h2>
        </div>
        {saved && (
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              activeNow ? 'bg-emerald-500/15 text-emerald-600' : 'bg-muted text-muted-foreground'
            }`}
          >
            {statusText}
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground mb-6">
        Inside this window (Dhaka dates, inclusive) the backend timer also runs the course scraper automatically at
        05:00 and 17:00. Outside it, update courses by hand below: click Execute Extraction to get a preview, check the
        results, then click SYNC TO DB to write them. Faculty sync is always manual.
      </p>
      {loadError && <p className="text-sm text-red-500">Could not load the current window: {loadError}</p>}
      {!loadError && saved === null && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      {!loadError && saved !== null && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <label htmlFor="scraper-window-enabled" className="flex items-center gap-3 text-sm font-semibold text-foreground">
            <input
              id="scraper-window-enabled"
              type="checkbox"
              checked={draft.enabled}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              className="w-4 h-4"
            />{' '}
            Enabled
          </label>
          <div className="space-y-2">
            <label htmlFor="scraper-window-start" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1">
              Start date
            </label>
            <input
              id="scraper-window-start"
              type="date"
              value={draft.start_date}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, start_date: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="scraper-window-end" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1">
              End date
            </label>
            <input
              id="scraper-window-end"
              type="date"
              value={draft.end_date}
              min={draft.start_date || undefined}
              disabled={saving}
              onChange={(e) => setDraft({ ...draft, end_date: e.target.value })}
              className={inputClass}
            />
          </div>
          <button
            onClick={handleSave}
            disabled={saving || !dirty || (draft.enabled && !datesValid)}
            className="px-5 py-3 bg-primary rounded-xl text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save window'}
          </button>
        </div>
      )}
    </div>
  );
}
