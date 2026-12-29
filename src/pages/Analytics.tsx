import { PostHogTelemetryPanel } from '../components/analytics/PostHogTelemetryPanel';

export function Analytics() {
  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div>
        <h1 className="page-title">Analytics Studio</h1>
        <p className="page-sub">How students use EWUmate</p>
      </div>

      <PostHogTelemetryPanel />
    </div>
  );
}
