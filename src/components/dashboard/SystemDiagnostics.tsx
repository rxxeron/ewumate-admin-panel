import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react';
import toast from 'react-hot-toast';
import { cn } from '../../lib/utils';

const NOT_CHECKED = 'Not checked yet';

export function SystemDiagnostics() {
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [infraStatus, setInfraStatus] = useState({
    scraper: NOT_CHECKED,
    azure: NOT_CHECKED,
    db: NOT_CHECKED,
    broadcaster: NOT_CHECKED
  });
  const [infraColors, setInfraColors] = useState({
    scraper: 'bg-slate-300 dark:bg-white/10 text-slate-400',
    azure: 'bg-slate-300 dark:bg-white/10 text-slate-400',
    db: 'bg-slate-300 dark:bg-white/10 text-slate-400',
    broadcaster: 'bg-slate-300 dark:bg-white/10 text-slate-400'
  });

  const checkInfrastructureHealth = async () => {
    setIsCheckingHealth(true);
    const toastId = toast.loading('Checking the system');
    
    let hasFailures = false;

    // 1. Check DB Edge Latency
    const startDb = performance.now();
    try {
      const { error } = await supabase.from('profiles').select('id').limit(1).maybeSingle();
      const endDb = performance.now();
      const latency = endDb - startDb;
      
      let status = 'Working';
      let color = 'bg-emerald-500 text-white';
      if (error) {
        hasFailures = true;
        status = 'Has a problem';
        color = 'bg-destructive text-destructive-foreground';
      } else if (latency > 1000) {
        status = 'Slow';
        color = 'bg-amber-500 text-white';
      } else if (latency > 300) {
        status = 'Working';
        color = 'bg-emerald-600 text-white';
      }
      
      setInfraStatus(prev => ({ ...prev, db: status }));
      setInfraColors(prev => ({ ...prev, db: color }));
    } catch {
      hasFailures = true;
      setInfraStatus(prev => ({ ...prev, db: 'Not answering' }));
      setInfraColors(prev => ({ ...prev, db: 'bg-destructive text-destructive-foreground' }));
    }

    // 2. Check Azure Function Connectivity (Securely via azure-admin-proxy)
    try {
      const res = await supabase.functions.invoke('azure-admin-proxy', {
        body: { action: 'portal_sync', semester: 'PING', preview: true }
      });
      if (!res.error) {
        setInfraStatus(prev => ({ ...prev, scraper: 'Working', azure: 'Working' }));
        setInfraColors(prev => ({ ...prev, scraper: 'bg-emerald-500 text-white', azure: 'bg-emerald-500 text-white' }));
      } else {
        hasFailures = true;
        setInfraStatus(prev => ({ ...prev, scraper: 'Has a problem', azure: 'Not answering' }));
        setInfraColors(prev => ({ ...prev, scraper: 'bg-destructive text-destructive-foreground', azure: 'bg-destructive text-destructive-foreground' }));
      }
    } catch {
      hasFailures = true;
      setInfraStatus(prev => ({ ...prev, scraper: 'Not answering', azure: 'Not answering' }));
      setInfraColors(prev => ({ ...prev, scraper: 'bg-destructive text-destructive-foreground', azure: 'bg-destructive text-destructive-foreground' }));
    }

    // 3. Check Broadcaster
    try {
      const { error } = await supabase.functions.invoke('broadcast', {
        body: { ping: true }
      });
      if (!error) {
        setInfraStatus(prev => ({ ...prev, broadcaster: 'Ready' }));
        setInfraColors(prev => ({ ...prev, broadcaster: 'bg-slate-400 text-white' }));
      } else {
        hasFailures = true;
        setInfraStatus(prev => ({ ...prev, broadcaster: 'Has a problem' }));
        setInfraColors(prev => ({ ...prev, broadcaster: 'bg-destructive text-destructive-foreground' }));
      }
    } catch {
      hasFailures = true;
      setInfraStatus(prev => ({ ...prev, broadcaster: 'Not answering' }));
      setInfraColors(prev => ({ ...prev, broadcaster: 'bg-destructive text-destructive-foreground' }));
    }

    setIsCheckingHealth(false);
    if (hasFailures) {
      toast.error('Something is not working. See the list.', { id: toastId });
    } else {
      toast.success('Everything is working', { id: toastId });
    }
  };

  const services = [['Portal scraper', infraStatus.scraper, infraColors.scraper], ['Azure', infraStatus.azure, infraColors.azure], ['Database', infraStatus.db, infraColors.db], ['Broadcaster', infraStatus.broadcaster, infraColors.broadcaster]];
  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="font-semibold text-[17px]">System diagnostics</h2>
        <button onClick={checkInfrastructureHealth} disabled={isCheckingHealth} className="text-sm font-semibold text-primary hover:underline disabled:opacity-60">
          {isCheckingHealth ? 'Checking' : 'Check now'}
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {services.map(([label, status, color]) => {
          const bad = color.includes('destructive'), unknown = status === NOT_CHECKED;
          const Icon = unknown ? CircleDashed : bad ? CircleAlert : CircleCheck;
          return (
            <div key={label} className="flex items-start gap-2.5">
              <Icon className={cn('w-5 h-5 shrink-0', unknown ? 'text-muted-foreground' : bad ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-300')} />
              <div>
                <div className="font-semibold text-[15px] leading-5">{label}</div>
                <div className="text-[13px] text-muted-foreground">{status}</div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
