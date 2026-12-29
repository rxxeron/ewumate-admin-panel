import {
  LayoutDashboard, LogOut, Users, BookOpen, Settings, Database, FileUp, Mail, CalendarDays, CalendarClock, ShieldCheck, Globe,
  Menu, TrendingUp, Sun, Moon, FolderOpen, Clock, Heart, GraduationCap, ChevronDown, ChevronRight, Smartphone,
  PanelLeftClose, PanelLeft, Search, Lock, Zap, Megaphone, CirclePlay, Star, type LucideIcon,
} from 'lucide-react';
import { useTheme } from './ThemeContext';
import { supabase } from '../lib/supabase';
import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation, Link, Outlet } from 'react-router-dom';
import { cn } from '../lib/utils';
import { CommandPalette } from './CommandPalette';

interface NavBadgeCounts {
  vault: number;
  hours: number;
  feedbacks: number;
  donations: number;
  proofs: number;
  reviews: number;
}

export function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    return localStorage.getItem('ewumate_admin_sidebar_collapsed') === 'true';
  });

  const toggleSidebarCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('ewumate_admin_sidebar_collapsed', String(next));
      return next;
    });
  };

  const isFacultyActive = ['/faculty', '/office-hours', '/faculty-assignments', '/faculty-reviews'].includes(location.pathname);
  const [isFacultyOpen, setIsFacultyOpen] = useState(isFacultyActive);

  useEffect(() => {
    if (isFacultyActive) {
      setIsFacultyOpen(true);
    }
  }, [location.pathname]);

  const [userProfile, setUserProfile] = useState<{ name: string; role: string; email?: string } | null>(null);
  const [badges, setBadges] = useState<NavBadgeCounts>({
    vault: 0,
    hours: 0,
    feedbacks: 0,
    donations: 0,
    proofs: 0,
    reviews: 0,
  });

  const fetchBadges = async () => {
    try {
      const [vaultRes, hoursRes, feedbacksRes, donationsRes, proofsRes, reviewsRes] = await Promise.all([
        supabase.from('study_materials').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('faculty_office_hours').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('feedbacks').select('id', { count: 'exact', head: true }).in('status', ['open', 'pending']),
        supabase.from('donations').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('faculty_assignment_submissions').select('id', { count: 'exact', head: true }).eq('status', 'PENDING'),
        supabase.from('faculty_reviews').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);

      setBadges({
        vault: vaultRes.count ?? 0,
        hours: hoursRes.count ?? 0,
        feedbacks: feedbacksRes.count ?? 0,
        donations: donationsRes.count ?? 0,
        proofs: proofsRes.count ?? 0,
        reviews: reviewsRes.count ?? 0,
      });
    } catch (e) {
      console.error('Error fetching sidebar badges:', e);
    }
  };

  useEffect(() => {
    async function fetchProfile() {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', user.id)
          .maybeSingle();

        const { data: admin } = await supabase
          .from('admin_users')
          .select('id')
          .eq('user_id', user.id)
          .maybeSingle();

        setUserProfile({
          name: profile?.full_name || user.email?.split('@')[0] || 'Admin',
          role: admin ? 'Admin' : 'Staff',
          email: user.email,
        });
      }
    }

    fetchProfile();
    fetchBadges();

    const badgeInterval = setInterval(() => {
      if (!document.hidden) fetchBadges();
    }, 120000);

    return () => {
      clearInterval(badgeInterval);
    };
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/login');
  };

  // Derive human-readable breadcrumb trail
  const breadcrumbs = useMemo(() => {
    const path = location.pathname;
    if (path === '/') return ['Overview'];

    const segments = path.split('/').filter(Boolean);
    const namesMap: Record<string, string> = {
      analytics: 'Analytics Studio',
      'active-semester': 'Active Semester',
      'calendar-editor': 'Academic Calendar',
      users: 'Student Directory',
      courses: 'Course Catalog',
      'academic-data': 'Global Master Data',
      scraper: 'Portal Scraper',
      'study-vault': 'Vault Moderation',
      'office-hours': 'Office Hours',
      'faculty-reviews': 'Student Reviews',
      'faculty-assignments': 'Proofs Moderation',
      tutorials: 'Tutorials',
      settings: 'App Config',
      feedbacks: 'Feedback Inbox',
      donations: 'Developer Support',
      'data-quality': 'Data Integrity',
      faculty: 'Faculty Directory',
      notifications: 'Push Broadcaster',
      'local-notifications': 'Local Alarms & Logs',
      parser: 'File Sync',
      'screen-locks': 'Screen Locks',
      'advising-sniper': 'Advising Sniper'
    };

    return segments.map((seg, idx) => {
      if (namesMap[seg]) return namesMap[seg];
      if (segments[idx - 1] === 'users') return 'Student details';
      return seg.replace(/-/g, ' ');
    });
  }, [location.pathname]);

  const toReview: [string, number][] = [
    ['/study-vault', badges.vault], ['/office-hours', badges.hours], ['/faculty-assignments', badges.proofs],
    ['/faculty-reviews', badges.reviews], ['/feedbacks', badges.feedbacks], ['/donations', badges.donations],
  ];
  const totalToReview = toReview.reduce((n, [, c]) => n + c, 0);

  const navRow = 'relative flex items-center gap-3 w-full h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors';
  const count = (n: number) => n > 0 && (isCollapsed
    ? <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
    : <span className="ml-auto text-xs text-muted-foreground">{n.toLocaleString()}</span>);

  const renderNavLink = (to: string, Icon: LucideIcon | null, label: string, badge = 0) => {
    const isActive = to === '/' ? location.pathname === '/' : location.pathname === to || location.pathname.startsWith(`${to}/`);
    return (
      <Link
        key={to}
        to={to}
        onClick={() => setIsMobileMenuOpen(false)}
        title={isCollapsed ? label : undefined}
        aria-current={isActive ? 'page' : undefined}
        className={cn(navRow, isCollapsed && 'justify-center', isActive ? 'bg-accent text-primary' : 'text-foreground hover:bg-muted')}
      >
        {Icon ? <Icon className={cn('w-[18px] h-[18px] shrink-0', !isActive && 'text-muted-foreground')} /> : <span className="w-[18px] shrink-0" />}
        {!isCollapsed && <span className="truncate">{label}</span>}
        {count(badge)}
      </Link>
    );
  };

  const group = (label: string) => isCollapsed
    ? <div className="h-3" />
    : <p className="px-2.5 pt-4 pb-1 text-xs font-medium text-muted-foreground">{label}</p>;
  const facultyCount = badges.hours + badges.proofs + badges.reviews;

  return (
    <div className="flex h-screen bg-background font-sans overflow-hidden relative">
      <CommandPalette />

      {isMobileMenuOpen && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setIsMobileMenuOpen(false)} />}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 bg-card flex flex-col transition-all duration-200 lg:relative lg:translate-x-0',
          isCollapsed ? 'w-18' : 'w-60',
          !isMobileMenuOpen && '-translate-x-full',
        )}
      >
        <div className={cn('h-16 px-4 flex items-center gap-3 shrink-0', isCollapsed && 'justify-center')}>
          <img src="/logo.png" alt="" className="w-9 h-9 rounded-lg shrink-0" />
          {!isCollapsed && (
            <>
              <div className="min-w-0 mr-auto">
                <div className="font-display font-semibold text-[17px] leading-5">EWUmate</div>
                <div className="text-[13px] leading-4 text-muted-foreground">Admin</div>
              </div>
              <button onClick={toggleSidebarCollapse} className="hidden lg:flex p-1.5 text-muted-foreground hover:text-foreground rounded-md" title="Make the menu small" aria-label="Make the menu small">
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <nav className="flex-1 px-3 pb-4 overflow-y-auto custom-scrollbar">
          {group('Overview & Insights')}
          {renderNavLink('/', LayoutDashboard, 'Dashboard Overview')}
          {renderNavLink('/analytics', TrendingUp, 'Analytics Studio')}

          {group('Academic Core')}
          {renderNavLink('/active-semester', CalendarClock, 'Active Semester')}
          {renderNavLink('/courses', BookOpen, 'Course Catalog')}
          {renderNavLink('/calendar-editor', CalendarDays, 'Academic Calendar')}
          {renderNavLink('/academic-data', Database, 'Global Master Data')}
          <button
            onClick={() => setIsFacultyOpen(!isFacultyOpen)}
            className={cn(navRow, isCollapsed && 'justify-center', 'text-foreground hover:bg-muted')}
            title={isCollapsed ? 'Faculty Hub' : undefined}
            aria-expanded={isFacultyOpen}
          >
            <GraduationCap className="w-[18px] h-[18px] shrink-0 text-muted-foreground" />
            {!isCollapsed && <span>Faculty Hub</span>}
            {!isFacultyOpen && count(facultyCount)}
            {!isCollapsed && <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', (isFacultyOpen || !facultyCount) && 'ml-auto', isFacultyOpen && 'rotate-180')} />}
          </button>
          {isFacultyOpen && (
            <>
              {renderNavLink('/faculty', isCollapsed ? Users : null, 'Directory')}
              {renderNavLink('/office-hours', isCollapsed ? Clock : null, 'Office Hours', badges.hours)}
              {renderNavLink('/faculty-assignments', isCollapsed ? ShieldCheck : null, 'Proofs Moderation', badges.proofs)}
              {renderNavLink('/faculty-reviews', isCollapsed ? Star : null, 'Student Reviews', badges.reviews)}
            </>
          )}

          {group('Community & Moderation')}
          {renderNavLink('/users', Users, 'Student Directory')}
          {renderNavLink('/study-vault', FolderOpen, 'Vault Moderation', badges.vault)}
          {renderNavLink('/feedbacks', Mail, 'Feedback Inbox', badges.feedbacks)}
          {renderNavLink('/tutorials', CirclePlay, 'Tutorials')}
          {renderNavLink('/donations', Heart, 'Developer Support', badges.donations)}

          {group('Automation & DevOps')}
          {renderNavLink('/advising-sniper', Zap, 'Advising Sniper')}
          {renderNavLink('/scraper', Globe, 'Portal Scraper')}
          {renderNavLink('/notifications', Megaphone, 'Push Broadcaster')}
          {renderNavLink('/local-notifications', Smartphone, 'Local Alarms & Logs')}
          {renderNavLink('/parser', FileUp, 'File Sync')}
          {renderNavLink('/data-quality', ShieldCheck, 'Data Integrity')}
          {renderNavLink('/screen-locks', Lock, 'Screen Locks')}
          {renderNavLink('/settings', Settings, 'App Config')}
        </nav>

        <div className="px-3 pb-3 shrink-0">
          {isCollapsed && (
            <button onClick={toggleSidebarCollapse} className={cn(navRow, 'justify-center text-muted-foreground hover:bg-muted')} title="Show the full menu" aria-label="Show the full menu">
              <PanelLeft className="w-[18px] h-[18px]" />
            </button>
          )}
          <button onClick={handleLogout} className={cn(navRow, isCollapsed && 'justify-center', 'text-foreground hover:bg-muted')} title={isCollapsed ? 'Logout' : undefined}>
            <LogOut className="w-[18px] h-[18px] shrink-0 text-muted-foreground" />
            {!isCollapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-auto relative custom-scrollbar flex flex-col min-w-0">
        <header className="h-16 bg-card sticky top-0 z-30 px-4 sm:px-6 lg:px-9 flex items-center gap-4 shrink-0">
          <button className="lg:hidden p-2 -ml-2 text-muted-foreground rounded-lg" onClick={() => setIsMobileMenuOpen(true)} aria-label="Open the menu">
            <Menu className="w-5 h-5" />
          </button>
          <div className="hidden sm:flex flex-1 basis-0 items-center gap-1 min-w-0 text-[13px] text-muted-foreground">
            <span>EWUmate</span>
            {breadcrumbs.map((crumb, idx) => (
              <span key={idx} className={cn('flex items-center gap-1 min-w-0', idx === breadcrumbs.length - 1 && 'text-foreground font-semibold text-[15px]')}>
                <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{crumb}</span>
              </span>
            ))}
          </div>

          <button
            onClick={() => window.dispatchEvent(new CustomEvent('open-command-palette'))}
            className="flex-1 sm:flex-none sm:w-64 lg:w-90 min-w-0 h-10 px-3.5 bg-background rounded-xl text-[13px] text-muted-foreground flex items-center gap-2.5"
          >
            <Search className="w-4 h-4 shrink-0" />
            <span className="truncate mr-auto">Search pages or students</span>
            <kbd className="hidden lg:inline text-xs">Ctrl K</kbd>
          </button>

          <div className="flex sm:flex-1 basis-0 items-center justify-end gap-3 sm:gap-4 shrink-0">
            {totalToReview > 0 && (
              <button
                onClick={() => navigate(toReview.find(([, n]) => n > 0)![0])}
                className="hidden sm:block text-[13px] text-muted-foreground hover:text-foreground whitespace-nowrap"
              >
                {totalToReview.toLocaleString()} to review
              </button>
            )}
            <button onClick={toggleTheme} className="p-2 text-muted-foreground hover:text-foreground rounded-lg" aria-label={theme === 'light' ? 'Use dark colours' : 'Use light colours'} title={theme === 'light' ? 'Use dark colours' : 'Use light colours'}>
              {theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
            </button>
            <div className="w-9 h-9 rounded-full bg-accent text-primary flex items-center justify-center font-bold text-sm" title={userProfile ? `${userProfile.name}, ${userProfile.role}` : undefined}>
              {userProfile?.name?.charAt(0).toUpperCase() || 'A'}
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="p-4 sm:p-6 lg:px-9 lg:py-7 w-full max-w-screen-2xl mx-auto flex-1">
          <Outlet />
        </div>
      </main>

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}
    </div>
  );
}
