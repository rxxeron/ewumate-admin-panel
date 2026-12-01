import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ShieldAlert, RefreshCw, Lock, Unlock, Save, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { cn } from '../lib/utils';

const APP_SCREENS: Array<{ path: string; label: string; group: string }> = [
  { path: '/advising-sniper', label: 'Advising Sniper (Whole Screen)', group: 'Advising Sniper' },
  { path: '/advising-sniper/faculty', label: 'Advising Sniper → Faculty List Tab', group: 'Advising Sniper' },
  { path: '/advising-sniper/automation', label: 'Advising Sniper → Automation Tab', group: 'Advising Sniper' },
  { path: '/advising', label: 'Pre-Advising & Schedule Gen', group: 'Academic' },
  { path: '/courses', label: 'Course Browser', group: 'Academic' },
  { path: '/schedule-manager', label: 'Schedule Manager', group: 'Academic' },
  { path: '/tasks', label: 'Tasks', group: 'Academic' },
  { path: '/semester-progress', label: 'Semester Progress', group: 'Academic' },
  { path: '/degree-progress', label: 'Degree Progress', group: 'Academic' },
  { path: '/semester-summary', label: 'Semester Summary', group: 'Academic' },
  { path: '/results/grade-entry', label: 'Grade Entry', group: 'Academic' },
  { path: '/services', label: 'Services Hub', group: 'Services' },
  { path: '/services/cover-page', label: 'Cover Page Generator', group: 'Services' },
  { path: '/services/faculty-list', label: 'Faculty List', group: 'Services' },
  { path: '/services/faculty-directory', label: 'Faculty Directory', group: 'Services' },
  { path: '/services/faculty-assignment', label: 'Faculty Assignment', group: 'Services' },
  { path: '/services/study-vault', label: 'Study Vault', group: 'Services' },
  { path: '/portal-sync', label: 'Portal Sync', group: 'Services' },
  { path: '/notifications', label: 'Notifications', group: 'General' },
  { path: '/profile', label: 'Profile', group: 'General' },
  { path: '/feedback', label: 'Feedback', group: 'General' },
  { path: '/tutorials', label: 'Tutorials', group: 'General' },
];

type ScreenRule = {
  locked: boolean;
  message: string;
  bypassText: string;
};

function parseBypassList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ScreenLocks() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [defaultMessage, setDefaultMessage] = useState('This feature is temporarily unavailable by admin.');
  const [globalBypassText, setGlobalBypassText] = useState('');
  const [screens, setScreens] = useState<Record<string, ScreenRule>>(() =>
    Object.fromEntries(APP_SCREENS.map((s) => [s.path, { locked: false, message: '', bypassText: '' }]))
  );

  useEffect(() => {
    fetchLocks();
  }, []);

  async function fetchLocks() {
    setLoading(true);
    const { data, error } = await supabase.from('screen_locks').select('*');
    if (error) {
      toast.error('Failed to load screen locks: ' + error.message);
    } else {
      const globalRow = (data || []).find((r: any) => r.path === '__global__');
      setGlobalBypassText(Array.isArray(globalRow?.bypass_users) ? globalRow.bypass_users.join(', ') : '');

      const merged: Record<string, ScreenRule> = {};
      APP_SCREENS.forEach((s) => {
        const existing = (data || []).find((r: any) => r.path === s.path);
        merged[s.path] = {
          locked: Boolean(existing?.locked),
          message: typeof existing?.message === 'string' ? existing.message : '',
          bypassText: Array.isArray(existing?.bypass_users) ? existing.bypass_users.join(', ') : '',
        };
      });
      setScreens(merged);
    }
    setLoading(false);
  }

  async function toggleLock(path: string, label: string, nextLocked: boolean) {
    const current = screens[path] || { locked: false, message: '', bypassText: '' };
    setScreens((prev) => ({
      ...prev,
      [path]: { ...current, locked: nextLocked },
    }));

    const { error } = await supabase.from('screen_locks').upsert(
      {
        path,
        label,
        locked: nextLocked,
        message: current.message.trim() || defaultMessage,
        bypass_users: parseBypassList(current.bypassText),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'path' }
    );

    if (error) {
      toast.error('Failed to update lock: ' + error.message);
      await fetchLocks();
    } else {
      toast.success(`${label} ${nextLocked ? 'locked' : 'unlocked'} (live)`);
    }
  }

  async function saveAll() {
    setSaving(true);
    const rows = [
      {
        path: '__global__',
        label: 'Global Bypass Users',
        locked: false,
        message: '',
        bypass_users: parseBypassList(globalBypassText),
        updated_at: new Date().toISOString(),
      },
      ...APP_SCREENS.map((s) => {
        const rule = screens[s.path] || { locked: false, message: '', bypassText: '' };
        return {
          path: s.path,
          label: s.label,
          locked: rule.locked,
          message: rule.message.trim() || defaultMessage,
          bypass_users: parseBypassList(rule.bypassText),
          updated_at: new Date().toISOString(),
        };
      }),
    ];

    const { error } = await supabase.from('screen_locks').upsert(rows, { onConflict: 'path' });
    setSaving(false);
    if (error) {
      toast.error('Failed to save screen locks: ' + error.message);
    } else {
      toast.success('All screen locks, messages & bypass users saved (live via Realtime)!');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin" />
      </div>
    );
  }

  const lockedCount = Object.values(screens).filter((s) => s.locked).length;

  return (
    <div className="space-y-6 w-full">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-3">
            <ShieldAlert className="w-8 h-8 text-amber-500" />
            Screen Locks (Realtime)
          </h2>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
            Toggle any screen or Advising Sniper tab ON/OFF in real time. Exempted users (Student ID, Email, or User ID) bypass locks.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400">
            {lockedCount} / {APP_SCREENS.length} Locked
          </span>
          <button
            type="button"
            onClick={saveAll}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save All'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-200 dark:border-white/5 p-5">
          <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1.5">
            Default Redirect Message (used if a screen has no custom message)
          </label>
          <input
            type="text"
            value={defaultMessage}
            onChange={(e) => setDefaultMessage(e.target.value)}
            className="w-full px-3.5 py-2 text-sm rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-slate-900 text-gray-900 dark:text-white"
            placeholder="This feature is temporarily unavailable by admin."
          />
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-emerald-200 dark:border-emerald-500/20 p-5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-1.5">
            <UserCheck className="w-4 h-4" />
            Global Bypass Users (overcome ALL screen locks — Student IDs, Emails, or User UUIDs)
          </label>
          <input
            type="text"
            value={globalBypassText}
            onChange={(e) => setGlobalBypassText(e.target.value)}
            className="w-full px-3.5 py-2 text-sm rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-slate-900 text-gray-900 dark:text-white"
            placeholder="e.g. 2025-2-50-009, tester@ewubd.edu"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {APP_SCREENS.map((s) => {
          const rule = screens[s.path] || { locked: false, message: '', bypassText: '' };
          return (
            <div
              key={s.path}
              className={cn(
                'p-4 rounded-2xl border transition-colors space-y-3 bg-white dark:bg-slate-800 shadow-sm',
                rule.locked
                  ? 'border-red-300 dark:border-red-500/40 bg-red-50/40 dark:bg-red-500/5'
                  : 'border-gray-200 dark:border-white/5'
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-0.5">
                    {s.group}
                  </span>
                  <p className="text-sm font-bold text-gray-900 dark:text-white leading-snug">{s.label}</p>
                  <p className="text-[11px] font-mono text-gray-400 dark:text-slate-500 truncate mt-0.5">{s.path}</p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleLock(s.path, s.label, !rule.locked)}
                  title={rule.locked ? 'Unlock screen' : 'Lock screen'}
                  className={cn(
                    'relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 mt-1',
                    rule.locked ? 'bg-red-500' : 'bg-gray-300 dark:bg-slate-700'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-4 w-4 transform rounded-full bg-white transition-transform',
                      rule.locked ? 'translate-x-6' : 'translate-x-1'
                    )}
                  />
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                {rule.locked ? (
                  <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                    <Lock className="w-3.5 h-3.5" /> Locked (Redirects to Dashboard)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <Unlock className="w-3.5 h-3.5" /> Accessible
                  </span>
                )}
              </div>

              <input
                type="text"
                value={rule.message}
                onChange={(e) =>
                  setScreens((prev) => ({
                    ...prev,
                    [s.path]: { ...rule, message: e.target.value },
                  }))
                }
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-slate-900 text-gray-800 dark:text-slate-200"
                placeholder="Custom redirect message (optional)"
              />

              <input
                type="text"
                value={rule.bypassText}
                onChange={(e) =>
                  setScreens((prev) => ({
                    ...prev,
                    [s.path]: { ...rule, bypassText: e.target.value },
                  }))
                }
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-emerald-200/70 dark:border-emerald-500/20 bg-emerald-50/30 dark:bg-slate-900 text-gray-800 dark:text-slate-200"
                placeholder="Bypass users (Student ID, Email, UUID)"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
