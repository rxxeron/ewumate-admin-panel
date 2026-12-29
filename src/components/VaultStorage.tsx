import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { useConfirm } from './ConfirmProvider';
import { supabase } from '../lib/supabase';
import { fileSize } from '../lib/vault';
import type { DriveAccount } from '../types';

const PURPOSE: Record<string, string> = { office_hours: 'Office hours', facultylist: 'Faculty list' };

function Bar({ share }: { share: number }) {
  return (
    <div className="h-2 rounded-full bg-muted overflow-hidden">
      <div className={`h-full rounded-full ${share > 0.9 ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
    </div>
  );
}

/** The Google Drive accounts the files are kept in. */
export function VaultStorage() {
  const confirm = useConfirm();
  const [accounts, setAccounts] = useState<DriveAccount[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('drive_accounts')
      .select('id, email, total_capacity_bytes, used_bytes, is_active, created_at, folder_id, purpose').order('email');
    if (error) console.error('Drive accounts:', error);
    setFailed(Boolean(error));
    if (!error) setAccounts(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (a: DriveAccount) => {
    if (a.is_active && !await confirm({
      title: 'Stop using this account?', description: `New files will not go to ${a.email}. Files already there stay and still open.`, confirmText: 'Stop using it',
    })) return;
    const { data, error } = await supabase.from('drive_accounts').update({ is_active: !a.is_active }).eq('id', a.id).select('id');
    if (error || !data?.length) return void toast.error('The account was not changed. Please try again.');
    setAccounts(l => l?.map(x => x.id === a.id ? { ...x, is_active: !a.is_active } : x) ?? null);
  };

  if (!accounts) {
    return (
      <div className="bg-card rounded-2xl py-16 text-center text-sm text-muted-foreground">
        {failed ? <>The accounts did not load. <button className="font-semibold text-primary" onClick={load}>Try again</button></> : 'Loading accounts'}
      </div>
    );
  }
  const used = accounts.reduce((n, a) => n + (a.used_bytes || 0), 0);
  const room = accounts.reduce((n, a) => n + (a.total_capacity_bytes || 0), 0);
  return (
    <div className="space-y-5">
      <div className="bg-card rounded-2xl p-6 space-y-4">
        <div>
          <div className="font-display font-bold text-2xl">{fileSize(used)} of {fileSize(room)} used</div>
          <p className="text-sm text-muted-foreground mt-1">Files are kept in {accounts.length} Google Drive accounts, not in Supabase.</p>
        </div>
        <Bar share={room ? used / room : 0} />
      </div>
      <div className="bg-card rounded-2xl divide-y divide-border">
        {accounts.map(a => (
          <div key={a.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
            <div className="flex-1 min-w-56">
              <div className="font-semibold text-[15px] truncate">{a.email}</div>
              <div className="text-[13px] text-muted-foreground">{PURPOSE[a.purpose ?? ''] ?? 'Study materials'}{a.is_active ? '' : ', not in use'}</div>
            </div>
            <div className="w-56 space-y-1.5">
              <div className="text-[13px] text-muted-foreground">{fileSize(a.used_bytes)} of {fileSize(a.total_capacity_bytes)}</div>
              <Bar share={a.total_capacity_bytes ? a.used_bytes / a.total_capacity_bytes : 0} />
            </div>
            <Button size="sm" variant="secondary" className="w-28" onClick={() => toggle(a)}>{a.is_active ? 'Stop using' : 'Use again'}</Button>
          </div>
        ))}
      </div>
    </div>
  );
}
