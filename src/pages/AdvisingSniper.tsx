import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { AdvisingSniperJob } from '../types';
import { useConfirm } from '../components/ConfirmProvider';
import {
  Crosshair,
  RefreshCw,
  Power,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Shield,
  ShieldOff,
  Eye,
  Trash2,
  Ban,
  Terminal,
  Layers,
  BookOpen,
  Award,
  X,
  Copy,
  ExternalLink,
  Bell,
  Send,
  Zap,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { cn } from '../lib/utils';
import { Link } from 'react-router-dom';

type StatusFilter = 'all' | 'success' | 'armed' | 'failed' | 'idle';
type DetailTab = 'enrolled' | 'preferences' | 'combinations' | 'logs';

const SNIPER_SCREEN_PATH = '/advising-sniper';
const DEFAULT_LOCK_MSG = 'Advising Sniper is temporarily disabled by admin.';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', {
    timeZone: 'Asia/Dhaka',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function getOutcomeMeta(job: AdvisingSniperJob) {
  const enrolledCount = Object.keys(job.enrolled || {}).length;
  const state = (job.state || 'SAVED').toUpperCase();

  if (state === 'COMPLETED') {
    return {
      key: 'success' as const,
      label: 'Succeeded',
      badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      icon: CheckCircle2,
    };
  }
  if (state === 'FAILED') {
    return {
      key: 'failed' as const,
      label: enrolledCount > 0 ? `Partial (${enrolledCount})` : 'Failed',
      badgeClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      icon: XCircle,
    };
  }
  if (state === 'BURST_ACTIVE') {
    return {
      key: 'armed' as const,
      label: 'Burst Active',
      badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 animate-pulse',
      icon: Crosshair,
    };
  }
  if (job.is_armed || state === 'ARMED' || state === 'DORMANT_STEALTH') {
    return {
      key: 'armed' as const,
      label: state === 'DORMANT_STEALTH' ? 'Stealth Armed' : 'Armed',
      badgeClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
      icon: Clock,
    };
  }
  if (state === 'CANCELLED') {
    return {
      key: 'idle' as const,
      label: 'Cancelled',
      badgeClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30',
      icon: Ban,
    };
  }
  if (state === 'DISARMED') {
    return {
      key: 'idle' as const,
      label: 'Disarmed',
      badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
      icon: ShieldOff,
    };
  }
  return {
    key: 'idle' as const,
    label: 'Saved',
    badgeClass: 'bg-muted text-muted-foreground border-border',
    icon: Clock,
  };
}

export function AdvisingSniper() {
  const confirm = useConfirm();

  const [jobs, setJobs] = useState<AdvisingSniperJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Feature On/Off state (backed by screen_locks '/advising-sniper')
  const [featureEnabled, setFeatureEnabled] = useState<boolean>(true);
  const [lockMessage, setLockMessage] = useState<string>(DEFAULT_LOCK_MSG);
  const [togglingFeature, setTogglingFeature] = useState(false);
  // null until the stored status has been read once; the button stays disabled until then.
  const [automationEnabled, setAutomationEnabled] = useState<boolean | null>(null);
  const [togglingAutomation, setTogglingAutomation] = useState(false);
  // Bumped on every automation write, so a Refresh that started earlier cannot overwrite it.
  const automationWriteSeq = useRef(0);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Detail modal
  const [selectedJob, setSelectedJob] = useState<AdvisingSniperJob | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('enrolled');

  // Custom notification modal
  const [notifyJob, setNotifyJob] = useState<AdvisingSniperJob | null>(null);
  const [notifTitle, setNotifTitle] = useState('Advising Sniper Action Needed');
  const [notifBody, setNotifBody] = useState(
    'Your scheduled advising time does not match your completed credits. Please turn off automation from Advising Sniper and update your schedule.'
  );
  const [notifLink, setNotifLink] = useState('/advising-sniper');
  const [sendingNotif, setSendingNotif] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll(silent = false) {
    if (!silent) setLoading(true);
    else setRefreshing(true);

    try {
      const seqAtStart = automationWriteSeq.current;
      const automationRes = await supabase
        .from('app_config')
        .select('value')
        .eq('key', 'sniper_automation')
        .maybeSingle();
      if (automationRes.error) {
        // Keep the last known status; a failed read is not "stopped".
        toast.error('Could not read automation status: ' + automationRes.error.message);
      } else if (seqAtStart === automationWriteSeq.current) {
        const automationValue = automationRes.data?.value as { enabled?: boolean } | string | null | undefined;
        const automationParsed = typeof automationValue === 'string' ? JSON.parse(automationValue) : automationValue;
        setAutomationEnabled(automationParsed?.enabled === true);
      }

      const [lockRes, jobsRes] = await Promise.all([
        supabase
          .from('screen_locks')
          .select('locked, message')
          .eq('path', SNIPER_SCREEN_PATH)
          .maybeSingle(),
        supabase
          .from('advising_sniper_jobs')
          .select(
            'id, user_id, student_id, credits_completed, scheduled_time, course_preferences, combinations, anti_bot_stealth, is_armed, state, active_tier, enrolled, logs, last_run_at, created_at, updated_at'
          )
          .order('updated_at', { ascending: false }),
      ]);

      if (lockRes.error) {
        console.warn('Failed to fetch screen lock for advising-sniper:', lockRes.error.message);
      } else if (lockRes.data) {
        setFeatureEnabled(!Boolean(lockRes.data.locked));
        if (typeof lockRes.data.message === 'string' && lockRes.data.message.trim()) {
          setLockMessage(lockRes.data.message);
        }
      } else {
        setFeatureEnabled(true);
      }

      if (jobsRes.error) {
        throw jobsRes.error;
      }

      const rawJobs = (jobsRes.data || []) as AdvisingSniperJob[];
      const userIds = Array.from(new Set(rawJobs.map((j) => j.user_id).filter(Boolean)));

      let profileMap: Record<string, AdvisingSniperJob['profile']> = {};
      if (userIds.length > 0) {
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, full_name, student_id, department_name, program_code, cgpa')
          .in('id', userIds);

        for (const p of profilesData || []) {
          profileMap[p.id] = {
            full_name: p.full_name,
            student_id: p.student_id,
            department_name: p.department_name,
            program_code: p.program_code,
            cgpa: p.cgpa,
          };
        }
      }

      setJobs(
        rawJobs.map((j) => ({
          ...j,
          course_preferences: j.course_preferences || {},
          combinations: Array.isArray(j.combinations) ? j.combinations : [],
          enrolled: j.enrolled || {},
          logs: Array.isArray(j.logs) ? j.logs : [],
          profile: profileMap[j.user_id] || null,
        }))
      );
    } catch (err: any) {
      toast.error('Failed to load Advising Sniper data: ' + err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function handleToggleFeature() {
    const nextEnabled = !featureEnabled;
    const nextLocked = !nextEnabled;

    setTogglingFeature(true);
    setFeatureEnabled(nextEnabled);

    const { error } = await supabase.from('screen_locks').upsert(
      {
        path: SNIPER_SCREEN_PATH,
        label: 'Advising Sniper (Whole Screen)',
        locked: nextLocked,
        message: lockMessage.trim() || DEFAULT_LOCK_MSG,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'path' }
    );

    setTogglingFeature(false);
    if (error) {
      setFeatureEnabled(!nextEnabled);
      toast.error('Failed to update feature status: ' + error.message);
    } else {
      toast.success(
        nextEnabled
          ? 'Advising Sniper is now ON (live for users)'
          : 'Advising Sniper is now OFF (locked for users)'
      );
    }
  }

  // The Azure sniper timer only launches armed jobs while this is on.
  async function handleToggleAutomation() {
    if (automationEnabled === null) return;
    const next = !automationEnabled;
    automationWriteSeq.current += 1;
    setTogglingAutomation(true);
    const { error } = await supabase.from('app_config').upsert(
      { key: 'sniper_automation', value: { enabled: next, changed_at: new Date().toISOString() } },
      { onConflict: 'key' }
    );
    setTogglingAutomation(false);
    if (error) {
      toast.error('Failed to update automation: ' + error.message);
      return;
    }
    automationWriteSeq.current += 1;
    setAutomationEnabled(next);
    toast.success(next ? 'Advising Sniper is ON: armed jobs will run at their scheduled times' : 'Advising Sniper is OFF: no jobs will run');
  }

  async function handleToggleArmJob(job: AdvisingSniperJob) {
    const nextArmed = !job.is_armed;
    const ok = await confirm({
      title: nextArmed ? 'Arm Sniper Job?' : 'Disarm Sniper Job?',
      description: nextArmed
        ? `Arm automated sniper for ${job.profile?.full_name || job.student_id} (${job.student_id})?`
        : `Turn off armed sniper for ${job.profile?.full_name || job.student_id} (${job.student_id})?`,
      confirmText: nextArmed ? 'Arm Job' : 'Disarm Job',
      variant: nextArmed ? 'default' : 'destructive',
    });
    if (!ok) return;

    const nextState = nextArmed ? 'ARMED' : 'DISARMED';
    const updatePayload: Record<string, any> = {
      is_armed: nextArmed,
      state: nextState,
    };
    if (nextArmed) {
      updatePayload.last_run_at = null;
    }

    const { error } = await supabase
      .from('advising_sniper_jobs')
      .update(updatePayload)
      .eq('id', job.id);

    if (error) {
      toast.error(`Failed to ${nextArmed ? 'arm' : 'disarm'} job: ` + error.message);
      return;
    }

    toast.success(`${nextArmed ? 'Armed' : 'Disarmed'} sniper for ${job.student_id}`);
    setJobs((prev) =>
      prev.map((j) =>
        j.id === job.id
          ? {
              ...j,
              is_armed: nextArmed,
              state: nextState,
              last_run_at: nextArmed ? null : j.last_run_at,
            }
          : j
      )
    );
    if (selectedJob?.id === job.id) {
      setSelectedJob((prev) =>
        prev
          ? {
              ...prev,
              is_armed: nextArmed,
              state: nextState,
              last_run_at: nextArmed ? null : prev.last_run_at,
            }
          : null
      );
    }
  }

  function openNotifyModal(job: AdvisingSniperJob) {
    setNotifyJob(job);
    setNotifTitle('Advising Sniper Action Needed');
    setNotifBody(
      'Your scheduled advising time does not match your completed credits. Please turn off automation from Advising Sniper and update your schedule.'
    );
    setNotifLink('/advising-sniper');
  }

  async function handleSendNotification(e: React.FormEvent) {
    e.preventDefault();
    if (!notifyJob) return;
    if (!notifTitle.trim() || !notifBody.trim()) {
      toast.error('Title and message are required');
      return;
    }

    setSendingNotif(true);
    try {
      const { error } = await supabase.functions.invoke('broadcast', {
        body: {
          title: notifTitle.trim(),
          body: notifBody.trim(),
          link: notifLink.trim() || undefined,
          targetUserId: notifyJob.user_id,
        },
      });
      if (error) throw error;
      toast.success(`Notification sent to ${notifyJob.profile?.full_name || notifyJob.student_id}`);
      setNotifyJob(null);
    } catch (err: any) {
      toast.error('Failed to send notification: ' + (err.message || 'Unknown error'));
    } finally {
      setSendingNotif(false);
    }
  }

  async function handleDeleteJob(job: AdvisingSniperJob) {
    const ok = await confirm({
      title: 'Delete Sniper Record?',
      description: `Permanently delete sniper config and logs for ${job.profile?.full_name || job.student_id} (${job.student_id})?`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!ok) return;

    const { error } = await supabase.from('advising_sniper_jobs').delete().eq('id', job.id);
    if (error) {
      toast.error('Failed to delete record: ' + error.message);
      return;
    }

    toast.success(`Deleted record for ${job.student_id}`);
    setJobs((prev) => prev.filter((j) => j.id !== job.id));
    if (selectedJob?.id === job.id) {
      setSelectedJob(null);
    }
  }

  const stats = useMemo(() => {
    let succeeded = 0;
    let armed = 0;
    let failed = 0;
    let totalEnrolledCourses = 0;

    for (const j of jobs) {
      const meta = getOutcomeMeta(j);
      if (meta.key === 'success') succeeded += 1;
      else if (meta.key === 'armed') armed += 1;
      else if (meta.key === 'failed') failed += 1;
      totalEnrolledCourses += Object.keys(j.enrolled || {}).length;
    }

    return {
      total: jobs.length,
      succeeded,
      armed,
      failed,
      totalEnrolledCourses,
    };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      const meta = getOutcomeMeta(job);
      if (statusFilter !== 'all' && meta.key !== statusFilter) {
        return false;
      }
      if (!q) return true;

      const name = (job.profile?.full_name || '').toLowerCase();
      const sid = (job.student_id || '').toLowerCase();
      const dept = (job.profile?.department_name || '').toLowerCase();
      const enrolledCodes = Object.keys(job.enrolled || {}).join(' ').toLowerCase();
      const prefCodes = Object.keys(job.course_preferences || {}).join(' ').toLowerCase();

      return (
        name.includes(q) ||
        sid.includes(q) ||
        dept.includes(q) ||
        enrolledCodes.includes(q) ||
        prefCodes.includes(q)
      );
    });
  }, [jobs, search, statusFilter]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-16">
        <RefreshCw className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header + Global Feature Switch */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Crosshair className="w-6 h-6 text-primary" />
            Advising Sniper
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor sniper users, course preferences, combinations, enrollment outcomes, and control feature availability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
            Refresh
          </button>

          <Link
            to="/screen-locks"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-card text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Advanced Locks
          </Link>
        </div>
      </div>

      {/* Master switch: no sniper run starts, and running ones stop, while this is off */}
      <div
        className={cn(
          'rounded-2xl border p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4',
          automationEnabled ? 'bg-emerald-500/5 border-emerald-500/25' : 'bg-rose-500/5 border-rose-500/25'
        )}
      >
        <div>
          <h2 className="text-sm font-bold text-foreground">
            Advising Sniper is {automationEnabled === null ? '...' : automationEnabled ? 'ON' : 'OFF'}
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {automationEnabled
              ? 'Armed jobs run at their scheduled times, and students can start one by hand.'
              : 'No sniper job runs, not even one a student starts by hand. Students can still save and arm jobs.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={automationEnabled === true}
          aria-label="Advising Sniper"
          disabled={togglingAutomation || automationEnabled === null}
          onClick={handleToggleAutomation}
          className={cn(
            'relative h-8 w-14 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-60',
            automationEnabled ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-600'
          )}
        >
          <span
            className={cn(
              'absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform',
              automationEnabled && 'translate-x-6'
            )}
          />
        </button>
      </div>

      {/* Feature ON / OFF Control Banner */}
      <div
        className={cn(
          'rounded-2xl border p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4',
          featureEnabled
            ? 'bg-emerald-500/5 border-emerald-500/25'
            : 'bg-rose-500/5 border-rose-500/25'
        )}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={cn(
              'p-2.5 rounded-xl shrink-0',
              featureEnabled
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            )}
          >
            <Power className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-bold text-foreground">
                Sniper screen in the app
              </h2>
              <span
                className={cn(
                  'px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border',
                  featureEnabled
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                )}
              >
                {featureEnabled ? 'ON · Live' : 'OFF · Locked'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {featureEnabled
                ? 'Students can open Advising Sniper, save preferences, and arm automated enrollment.'
                : 'Advising Sniper screen is locked for all students (except bypass users configured in Screen Locks).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={togglingFeature}
            onClick={handleToggleFeature}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm disabled:opacity-60',
              featureEnabled
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            )}
          >
            <Power className="w-4 h-4" />
            {featureEnabled ? 'Lock screen' : 'Unlock screen'}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-xs font-medium text-muted-foreground">Total Sniper Users</p>
          <p className="text-2xl font-bold text-foreground mt-1">{stats.total}</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            {stats.totalEnrolledCourses} total courses enrolled
          </p>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Succeeded</p>
          <p className="text-2xl font-bold text-foreground mt-1">{stats.succeeded}</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            {stats.total > 0 ? `${Math.round((stats.succeeded / stats.total) * 100)}% success rate` : 'No runs yet'}
          </p>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Armed / Running</p>
          <p className="text-2xl font-bold text-foreground mt-1">{stats.armed}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Waiting or actively bursting</p>
        </div>
        <div className="bg-card border border-border rounded-2xl p-4">
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">Failed</p>
          <p className="text-2xl font-bold text-foreground mt-1">{stats.failed}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Timeout, invalid creds, or full</p>
        </div>
      </div>

      {/* Search & Status Filters */}
      <div className="bg-card border border-border rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student ID, name, dept, or course..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${jobs.length})` },
              { id: 'success', label: `Succeeded (${stats.succeeded})` },
              { id: 'armed', label: `Armed (${stats.armed})` },
              { id: 'failed', label: `Failed (${stats.failed})` },
              {
                id: 'idle',
                label: `Saved / Disarmed (${jobs.length - stats.succeeded - stats.armed - stats.failed})`,
              },
            ] as Array<{ id: StatusFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
                statusFilter === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Organized Users Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Outcome</th>
                <th className="py-3 px-4">Enrolled Courses</th>
                <th className="py-3 px-4">Config & Tiers</th>
                <th className="py-3 px-4">Schedule & Last Run</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-xs">
              {filteredJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    No advising sniper records match your filter.
                  </td>
                </tr>
              ) : (
                filteredJobs.map((job) => {
                  const meta = getOutcomeMeta(job);
                  const OutcomeIcon = meta.icon;
                  const enrolledEntries = Object.entries(job.enrolled || {});
                  const prefCount = Object.keys(job.course_preferences || {}).length;
                  const comboCount = (job.combinations || []).length;

                  return (
                    <tr key={job.id} className="hover:bg-muted/30 transition-colors">
                      {/* Student */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-semibold text-foreground">
                          {job.profile?.full_name || 'Unknown Student'}
                        </div>
                        <div className="font-mono text-[11px] text-primary mt-0.5">
                          {job.student_id}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {[
                            job.profile?.program_code || job.profile?.department_name,
                            job.credits_completed != null ? `${job.credits_completed} cr` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                      </td>

                      {/* Outcome */}
                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border',
                            meta.badgeClass
                          )}
                        >
                          <OutcomeIcon className="w-3.5 h-3.5" />
                          {meta.label}
                        </span>
                        <div className="flex items-center gap-1.5 mt-1.5 text-[10px] text-muted-foreground">
                          {job.anti_bot_stealth ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <Shield className="w-3 h-3" /> Stealth
                            </span>
                          ) : (
                            <span>Direct</span>
                          )}
                          {job.active_tier ? <span>· Tier {job.active_tier}</span> : null}
                        </div>
                      </td>

                      {/* Enrolled Courses */}
                      <td className="py-3.5 px-4 align-top">
                        {enrolledEntries.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 max-w-xs">
                            {enrolledEntries.map(([code, info]) => (
                              <span
                                key={code}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-mono text-[11px]"
                              >
                                {code}
                                {info?.section ? `·S${info.section}` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Config & Tiers */}
                      <td className="py-3.5 px-4 align-top text-muted-foreground">
                        <div>
                          <span className="font-semibold text-foreground">{prefCount}</span> target
                          course{prefCount === 1 ? '' : 's'}
                        </div>
                        <div className="mt-0.5">
                          <span className="font-semibold text-foreground">{comboCount}</span> combo
                          tier{comboCount === 1 ? '' : 's'}
                        </div>
                        <div className="mt-0.5 text-[10px]">
                          {(job.logs || []).length} log line{(job.logs || []).length === 1 ? '' : 's'}
                        </div>
                      </td>

                      {/* Schedule & Last Run */}
                      <td className="py-3.5 px-4 align-top text-[11px] text-muted-foreground">
                        <div>
                          <span className="font-medium text-foreground">Target:</span>{' '}
                          {formatDateTime(job.scheduled_time)}
                        </div>
                        <div className="mt-0.5">
                          <span className="font-medium text-foreground">Last run:</span>{' '}
                          {formatDateTime(job.last_run_at)}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedJob(job);
                              setDetailTab(enrolledEntries.length > 0 ? 'enrolled' : 'preferences');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 font-semibold transition-colors cursor-pointer"
                            title="View organized data & logs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleArmJob(job)}
                            className={cn(
                              'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer',
                              job.is_armed
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
                                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                            )}
                            title={job.is_armed ? 'Disarm / turn off this job' : 'Arm / turn on this job'}
                          >
                            {job.is_armed ? (
                              <>
                                <Ban className="w-3.5 h-3.5" />
                                Disarm
                              </>
                            ) : (
                              <>
                                <Zap className="w-3.5 h-3.5" />
                                Arm
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => openNotifyModal(job)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 font-semibold transition-colors cursor-pointer"
                            title="Send custom push notification to this user"
                          >
                            <Bell className="w-3.5 h-3.5" />
                            Notify
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteJob(job)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title="Delete record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Organized Detail Modal */}
      {selectedJob && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedJob(null)}
        >
          <div
            className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-base font-bold text-foreground">
                    {selectedJob.profile?.full_name || 'Unknown Student'}
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-muted text-foreground">
                    {selectedJob.student_id}
                  </span>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[10px] font-bold border',
                      getOutcomeMeta(selectedJob).badgeClass
                    )}
                  >
                    {getOutcomeMeta(selectedJob).label}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Scheduled: {formatDateTime(selectedJob.scheduled_time)} · Last run:{' '}
                  {formatDateTime(selectedJob.last_run_at)} · Active Tier:{' '}
                  {selectedJob.active_tier ?? '—'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="px-6 pt-3 border-b border-border flex items-center gap-2 overflow-x-auto">
              {(
                [
                  {
                    id: 'enrolled',
                    label: `Enrolled (${Object.keys(selectedJob.enrolled || {}).length})`,
                    icon: Award,
                  },
                  {
                    id: 'preferences',
                    label: `Preferences (${Object.keys(selectedJob.course_preferences || {}).length})`,
                    icon: BookOpen,
                  },
                  {
                    id: 'combinations',
                    label: `Combinations (${(selectedJob.combinations || []).length})`,
                    icon: Layers,
                  },
                  {
                    id: 'logs',
                    label: `Logs (${(selectedJob.logs || []).length})`,
                    icon: Terminal,
                  },
                ] as Array<{ id: DetailTab; label: string; icon: any }>
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                      detailTab === t.id
                        ? 'border-primary text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {detailTab === 'enrolled' && (
                <div>
                  {Object.keys(selectedJob.enrolled || {}).length === 0 ? (
                    <div className="text-center py-10 text-sm text-muted-foreground">
                      No courses recorded as enrolled yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {Object.entries(selectedJob.enrolled || {}).map(([code, info]) => (
                        <div
                          key={code}
                          className="p-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-sm text-foreground">
                              {code}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                              Section {info?.section ?? '—'}
                            </span>
                          </div>
                          {info?.faculty && (
                            <p className="text-xs text-muted-foreground mt-1.5">
                              Faculty: <span className="text-foreground">{info.faculty}</span>
                            </p>
                          )}
                          {info?.timing && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Timing: <span className="text-foreground">{info.timing}</span>
                            </p>
                          )}
                          {info?.section_id && (
                            <p className="text-[11px] font-mono text-muted-foreground mt-1">
                              Section ID: {info.section_id}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'preferences' && (
                <div className="space-y-3">
                  {Object.keys(selectedJob.course_preferences || {}).length === 0 ? (
                    <div className="text-center py-10 text-sm text-muted-foreground">
                      No course preferences saved.
                    </div>
                  ) : (
                    Object.entries(selectedJob.course_preferences || {}).map(([courseCode, prefs]) => {
                      const list = Array.isArray(prefs) ? prefs : [prefs];
                      return (
                        <div
                          key={courseCode}
                          className="p-4 rounded-xl border border-border bg-muted/20"
                        >
                          <div className="font-mono font-bold text-sm text-foreground mb-2">
                            {courseCode}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {list.map((item: any, idx: number) => (
                              <div
                                key={idx}
                                className="px-2.5 py-1.5 rounded-lg bg-card border border-border text-xs"
                              >
                                <span className="text-muted-foreground mr-1.5">#{idx + 1}</span>
                                <span className="font-semibold text-foreground">
                                  {item?.faculty || item?.faculty_name || 'Any'}
                                </span>
                                {item?.section && (
                                  <span className="ml-1.5 font-mono text-primary">
                                    Sec {item.section}
                                  </span>
                                )}
                                {item?.timing && (
                                  <span className="ml-1.5 text-[11px] text-muted-foreground">
                                    ({item.timing})
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {detailTab === 'combinations' && (
                <div className="space-y-3">
                  {(selectedJob.combinations || []).length === 0 ? (
                    <div className="text-center py-10 text-sm text-muted-foreground">
                      No combinations generated.
                    </div>
                  ) : (
                    (selectedJob.combinations || []).map((combo, idx) => {
                      const tier = combo.tier ?? idx + 1;
                      const isActiveTier = selectedJob.active_tier === tier;
                      return (
                        <div
                          key={idx}
                          className={cn(
                            'p-4 rounded-xl border',
                            isActiveTier
                              ? 'border-primary/40 bg-primary/5'
                              : 'border-border bg-muted/20'
                          )}
                        >
                          <div className="flex items-center justify-between mb-2.5">
                            <span className="text-xs font-bold text-foreground">
                              Tier {tier}
                            </span>
                            {isActiveTier && (
                              <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-bold">
                                Active Tier
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {(combo.courses || []).map((c, cIdx) => (
                              <div
                                key={cIdx}
                                className="p-2.5 rounded-lg bg-card border border-border text-xs flex items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-mono font-bold text-foreground">
                                    {c.course_code}
                                  </span>
                                  <span className="ml-1.5 text-primary font-mono">
                                    Sec {c.section}
                                  </span>
                                  {c.faculty && (
                                    <div className="text-[11px] text-muted-foreground">
                                      {c.faculty}
                                    </div>
                                  )}
                                </div>
                                {c.timing && (
                                  <span className="text-[11px] text-muted-foreground text-right">
                                    {c.timing}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {detailTab === 'logs' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Execution Logs
                    </span>
                    {(selectedJob.logs || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText((selectedJob.logs || []).join('\n'));
                          toast.success('Logs copied to clipboard');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-muted text-xs font-medium text-foreground hover:bg-muted/80 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        Copy Logs
                      </button>
                    )}
                  </div>
                  {(selectedJob.logs || []).length === 0 ? (
                    <div className="text-center py-10 text-sm text-muted-foreground">
                      No execution logs recorded.
                    </div>
                  ) : (
                    <pre className="p-4 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-96">
                      {(selectedJob.logs || []).join('\n')}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom User Notification Modal */}
      {notifyJob && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !sendingNotif && setNotifyJob(null)}
        >
          <div
            className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Send Notification to User
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {notifyJob.profile?.full_name || 'Unknown Student'} ·{' '}
                    <span className="font-mono">{notifyJob.student_id}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sendingNotif}
                onClick={() => setNotifyJob(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendNotification} className="p-6 space-y-4">
              {/* Quick Presets */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Quick Presets
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifTitle('Advising Sniper Action Needed');
                      setNotifBody(
                        'Your scheduled advising time does not match your completed credits. Please turn off automation from Advising Sniper and update your schedule.'
                      );
                      setNotifLink('/advising-sniper');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 text-[11px] font-semibold hover:bg-amber-500/20 transition-colors cursor-pointer"
                  >
                    Credit / Time Mismatch (Turn Off Automation)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifTitle('Advising Sniper Disarmed');
                      setNotifBody(
                        'Your Advising Sniper automation has been turned off by an administrator. Please review your advising settings.'
                      );
                      setNotifLink('/advising-sniper');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-muted text-muted-foreground hover:text-foreground border border-border text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Disarmed Notice
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Title</label>
                <input
                  type="text"
                  required
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  placeholder="Notification title..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Message</label>
                <textarea
                  required
                  rows={4}
                  value={notifBody}
                  onChange={(e) => setNotifBody(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-y"
                  placeholder="Write custom notification message..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Deep Link Route <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={notifLink}
                  onChange={(e) => setNotifLink(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  placeholder="/advising-sniper"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={sendingNotif}
                  onClick={() => setNotifyJob(null)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingNotif}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingNotif ? 'Sending...' : 'Send Notification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
