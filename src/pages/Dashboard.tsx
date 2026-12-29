import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronRight, FolderOpen, Globe, Mail, Megaphone } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '../lib/supabase';
import { semesterName } from '../lib/vault';
import { Button } from '../components/ui/Button';
import { Facts, PageHeader } from '../components/ui/Page';
import type { Profile, DashboardStats, SemesterTrackStats } from '../types';
import { useTheme } from '../components/ThemeContext';
import { CardSkeleton, Skeleton } from '../components/Skeleton';
import { StatsGrid } from '../components/dashboard/StatsGrid';
import { SystemDiagnostics } from '../components/dashboard/SystemDiagnostics';
import { cn } from '../lib/utils';

export function Dashboard() {
  const { theme } = useTheme();
  const [stats, setStats] = useState<DashboardStats>({
    users: 0,
    activeUsers24h: 0,
    programs: 0,
    courses: 0,
    notifications: 0,
    pendingFeedbacks: 0,
    inProgressFeedbacks: 0,
    resolvedFeedbacks: 0,
    ignoredFeedbacks: 0,
  });
  const [recentUsers, setRecentUsers] = useState<Profile[]>([]);
  const [activeUsers, setActiveUsers] = useState<Array<Profile & { phSessions?: number; phLastSeen?: string | null }>>([]);
  const [topScreens, setTopScreens] = useState<Array<{ screen: string; views: number; users: number }>>([]);
  const [semesterStats, setSemesterStats] = useState<Record<string, SemesterTrackStats>>({});
  const [registrationTrend, setRegistrationTrend] = useState<any[]>([]);
  const [activityTrend, setActivityTrend] = useState<any[]>([]);
  const [vaultStats, setVaultStats] = useState({
    pending: 0,
    removalRequested: 0,
    approved: 0,
    rejected: 0,
    total: 0
  });
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  

  const fetchDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      else setIsRefreshing(true);

      const [dashRes, phRes] = await Promise.all([
        supabase.rpc('get_admin_dashboard_stats'),
        supabase.functions.invoke('posthog-proxy', { body: { days: 7 } }).catch(() => ({ data: null, error: null })),
      ]);
      if (dashRes.error) throw dashRes.error;
      const data = dashRes.data;
      const ph = phRes?.data as any;

      if (data) {
        setStats({
          users: data.stats.users || 0,
          activeUsers24h: Math.max(data.stats.activeUsers24h || 0, ph?.configured ? (ph.summary?.dau ?? 0) : 0),
          programs: data.stats.programs || 0,
          courses: data.stats.courses || 0,
          notifications: data.stats.notifications || 0,
          pendingFeedbacks: data.stats.pendingFeedbacks || 0,
          inProgressFeedbacks: data.stats.inProgressFeedbacks || 0,
          resolvedFeedbacks: data.stats.resolvedFeedbacks || 0,
          ignoredFeedbacks: data.stats.ignoredFeedbacks || 0,
        });

        setVaultStats({
          pending: data.vaultStats.pending || 0,
          removalRequested: data.vaultStats.removalRequested || 0,
          approved: data.vaultStats.approved || 0,
          rejected: data.vaultStats.rejected || 0,
          total: data.vaultStats.total || 0
        });

        setRecentUsers((data.recentUsers as Profile[]) || []);
        const phUsersMap = new Map<string, { sessions: number; lastSeen: string }>();
        if (ph?.configured && Array.isArray(ph.activeUsers)) {
          for (const u of ph.activeUsers) {
            phUsersMap.set(String(u.distinctId), {
              sessions: Number(u.sessions ?? 0),
              lastSeen: String(u.lastSeen ?? ''),
            });
          }
        }
        const mergedActive = ((data.activeUsers as Profile[]) || []).map((u) => {
          const phU = phUsersMap.get(u.id);
          return {
            ...u,
            phSessions: phU?.sessions ?? 0,
            phLastSeen: phU?.lastSeen || u.last_active_at,
          };
        });
        setActiveUsers(mergedActive);
        setSemesterStats(data.semesterStats || {});
        setRegistrationTrend(data.registrationTrend || []);
        if (ph?.configured) {
          const histMap = new Map<string, number>();
          for (const row of (data.activityTrend || []) as any[]) {
            histMap.set(String(row.date), Number(row.active ?? row.users ?? 0));
          }
          const mergedTrend = (ph.dailyTrend || []).slice(-7).map((d: any) => ({
            ...d,
            users: Math.max(Number(d.users ?? 0), histMap.get(String(d.date)) ?? 0),
          }));
          setActivityTrend(mergedTrend);
          setTopScreens((ph.topScreens || []).slice(0, 6));
        } else {
          setActivityTrend((data.activityTrend || []).map((d: any) => ({ ...d, users: d.active ?? d.users ?? 0 })));
        }
      }
    } catch (err) {
      console.error('Failed to fetch dashboard data:', err);
      toast.error('The dashboard did not load. Please try again.');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const toggleTrackState = async (track: string, field: 'is_advising_open' | 'is_next_semester_open', currentValue: boolean) => {
    const newValue = !currentValue;
    
    // Optimistic state update
    setSemesterStats(prev => {
      if (!prev[track]) return prev;
      return {
        ...prev,
        [track]: {
          ...prev[track],
          [field]: newValue
        }
      };
    });

    const { error } = await supabase
      .from('active_semester')
      .update({ [field]: newValue })
      .eq('track', track);

    if (error) {
      toast.error(`Failed to update ${track}: ${error.message}`);
      fetchDashboardData(true);
    } else {
      toast.success(`${trackName(track)}: ${field === 'is_advising_open' ? 'advising' : 'next semester screen'} is ${newValue ? 'on' : 'off'}`);
    }
  };

  if (loading) {
    return (
      <div className="space-y-8 animate-in fade-in duration-500">
        <div className="flex justify-between items-center">
          <Skeleton className="w-64 h-10" />
          <Skeleton className="w-48 h-10 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
           <Skeleton className="lg:col-span-2 h-[400px] rounded-3xl" />
           <Skeleton className="h-[400px] rounded-3xl" />
        </div>
      </div>
    );
  }

  const axis = theme === 'dark' ? '#9C90B8' : '#7B6F93';
  const accent = theme === 'dark' ? '#7DB9FF' : '#1561BD';
  const line = theme === 'dark' ? '#42375F' : '#E9DFE0';
  const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const seen = (d?: string | null) => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'Never';
  const most = Math.max(1, ...topScreens.map(t => t.users));

  return (
    <div className="space-y-5">
      <PageHeader title="Platform Insights" sub={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}>
        <Button variant="secondary" onClick={() => fetchDashboardData(true)} disabled={isRefreshing}>{isRefreshing ? 'Refreshing' : 'Refresh'}</Button>
      </PageHeader>

      <StatsGrid stats={stats} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Growth trend" sub="New students per day, last 14 days">
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={registrationTrend} margin={{ top: 8, right: 0, bottom: 0, left: -22 }}>
              <CartesianGrid vertical={false} stroke={line} />
              <XAxis dataKey="date" tickFormatter={day} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: axis }} minTickGap={28} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: axis }} allowDecimals={false} />
              <Tooltip cursor={{ fill: line, opacity: 0.4 }} content={<Tip unit="new students" />} />
              <Bar dataKey="count" fill={accent} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Activity" sub={`Students per day, last ${activityTrend.length || 7} days`}>
          <ResponsiveContainer width="100%" height={230}>
            <AreaChart data={activityTrend} margin={{ top: 8, right: 0, bottom: 0, left: -22 }}>
              <CartesianGrid vertical={false} stroke={line} />
              <XAxis dataKey="date" tickFormatter={day} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: axis }} minTickGap={28} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: axis }} allowDecimals={false} />
              <Tooltip content={<Tip unit="students" />} />
              <Area type="linear" dataKey="users" stroke={accent} strokeWidth={2.5} fill={accent} fillOpacity={0.14} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-5">
        <div className="bg-card rounded-2xl p-5 divide-y divide-border">
          <div className="pb-5"><SystemDiagnostics /></div>
          <div className="py-5">
            <Heading title="Feedback" action="Manage" to="/feedbacks" />
            <Facts items={[[stats.pendingFeedbacks, 'pending'], [stats.inProgressFeedbacks, 'in progress'], [stats.resolvedFeedbacks, 'resolved'], [stats.ignoredFeedbacks, 'ignored']]} />
          </div>
          <div className="pt-5">
            <Heading title="Study vault" action="Manage" to="/study-vault" />
            <Facts items={[[vaultStats.pending, 'to check'], [vaultStats.removalRequested, 'to remove'], [vaultStats.approved, 'live'], [vaultStats.rejected, 'declined']]} />
          </div>
        </div>
        <div className="bg-card rounded-2xl p-5">
          <h2 className="font-semibold text-[17px] mb-1">Quick actions</h2>
          <div className="divide-y divide-border">
            {([[Mail, 'Feedback', '/feedbacks'], [FolderOpen, 'Study vault', '/study-vault'], [Globe, 'Run the scraper', '/scraper'], [Megaphone, 'Send a notification', '/notifications']] as const).map(([Icon, label, to]) => (
              <Link key={to} to={to} className="flex items-center gap-3 h-14 text-[15px] hover:text-primary">
                <Icon className="w-5 h-5 text-primary" /> <span className="mr-auto">{label}</span> <ChevronRight className="w-5 h-5 text-muted-foreground" />
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {Object.entries(semesterStats).map(([track, data]) => (
          <div key={track} className="bg-card rounded-2xl p-5">
            <Heading title={trackName(track)} action="Edit dates" to="/active-semester" />
            <div className="grid grid-cols-2 gap-5">
              {([['Current', data.current, data.current_courses, data.current_sections], ['Next', data.next, data.next_courses, data.next_sections]] as const).map(([label, name, courses, sections]) => (
                <div key={label}>
                  <div className="text-[13px] text-muted-foreground">{label}</div>
                  <div className="font-display font-bold text-xl">{semesterName(name) || 'Not set'}</div>
                  <div className="text-[13px] text-muted-foreground">{(courses ?? 0).toLocaleString()} courses, {(sections ?? 0).toLocaleString()} sections</div>
                </div>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3 mt-4 pt-4 border-t border-border">
              <Toggle label="Advising system" on={data.is_advising_open} onChange={() => toggleTrackState(track, 'is_advising_open', data.is_advising_open)} />
              <Toggle label="Next semester screen" on={data.is_next_semester_open} onChange={() => toggleTrackState(track, 'is_next_semester_open', data.is_next_semester_open)} />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <People title="New students" people={recentUsers} fact={u => u.program_code || u.student_id || ''} time={u => day(u.created_at)} />
        <People
          title="Recent activity" people={activeUsers}
          fact={u => `${u.app_open_count || 0} active days${u.phSessions ? `, ${u.phSessions} sessions this week` : ''}`} time={u => seen(u.phLastSeen || u.last_active_at)}
        />
      </div>

      {topScreens.length > 0 && (
        <div className="bg-card rounded-2xl p-5">
          <Heading title="Top screens this week" action="See all" to="/analytics" />
          <div className="space-y-3">
            {topScreens.map(t => (
              <div key={t.screen} className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-4 text-sm">
                <span className="truncate">{t.screen}</span>
                <span className="h-2 rounded-full bg-muted overflow-hidden"><span className="block h-full rounded-full bg-primary" style={{ width: `${t.users / most * 100}%` }} /></span>
                <span className="text-[13px] text-muted-foreground whitespace-nowrap">{t.users.toLocaleString()} students, {t.views.toLocaleString()} views</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const trackName = (t: string) => ({ tri_semester: 'Tri-semester', bi_semester_phrm: 'Bi-semester, Pharmacy', bi_semester_llb: 'Bi-semester, Law' }[t] ?? t.replace(/_/g, ' '));

function Panel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="bg-card rounded-2xl p-5 min-w-0">
      <h2 className="font-semibold text-[17px]">{title}</h2>
      <p className="text-[13px] text-muted-foreground mt-1 mb-4">{sub}</p>
      {children}
    </div>
  );
}

function Heading({ title, action, to }: { title: string; action: string; to: string }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-4">
      <h2 className="font-semibold text-[17px]">{title}</h2>
      <Link to={to} className="text-sm font-semibold text-primary hover:underline">{action}</Link>
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-[15px] cursor-pointer">
      {label}
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onChange} className={cn('w-11 h-6.5 rounded-full p-[3px] transition-colors shrink-0', on ? 'bg-primary' : 'bg-border')}>
        <span className={cn('block w-5 h-5 rounded-full bg-white transition-transform', on && 'translate-x-[18px]')} />
      </button>
    </label>
  );
}

type Person = Profile & { phSessions?: number; phLastSeen?: string | null };
function People({ title, people, fact, time }: { title: string; people: Person[]; fact: (u: Person) => string; time: (u: Person) => string }) {
  return (
    <div className="bg-card rounded-2xl p-5">
      <Heading title={title} action="See all" to="/users" />
      <div className="divide-y divide-border -my-1">
        {people.length === 0 && <p className="py-4 text-sm text-muted-foreground">Nobody yet</p>}
        {people.map(u => (
          <Link key={u.id} to={`/users/${u.id}`} className="flex items-center gap-3 py-3 group">
            <span className="w-10 h-10 rounded-full bg-accent text-primary flex items-center justify-center font-bold text-sm shrink-0">
              {(u.full_name || '?').split(' ').slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase()}
            </span>
            <span className="min-w-0 mr-auto">
              <span className="block font-semibold text-[15px] truncate group-hover:text-primary">{u.full_name || 'No name'}</span>
              <span className="block text-[13px] text-muted-foreground truncate">{fact(u)}</span>
            </span>
            <span className="text-[13px] text-muted-foreground whitespace-nowrap">{time(u)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover rounded-xl shadow-xl px-3 py-2 text-[13px]">
      <div className="text-muted-foreground">{label && new Date(label).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</div>
      <div className="font-semibold">{payload[0].value.toLocaleString()} {unit}</div>
    </div>
  );
}
