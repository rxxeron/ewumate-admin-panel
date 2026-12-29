import { Facts } from '../ui/Page';
import type { DashboardStats } from '../../types';

export function StatsGrid({ stats }: { stats: DashboardStats }) {
  return (
    <div className="bg-card rounded-2xl p-5">
      <Facts items={[[stats.users, 'students'], [stats.activeUsers24h, 'active in 24 hours'], [stats.programs, 'programmes'], [stats.courses, 'live courses']]} />
    </div>
  );
}
