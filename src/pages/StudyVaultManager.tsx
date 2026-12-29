import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RefreshCw, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useConfirm } from '../components/ConfirmProvider';
import { VaultStorage } from '../components/VaultStorage';
import { Button } from '../components/ui/Button';
import { CourseCode, PageHeader, SearchField, Tabs } from '../components/ui/Page';
import { Select } from '../components/ui/Select';
import { useDatabaseOptions } from '../hooks/useDatabaseOptions';
import { supabase } from '../lib/supabase';
import {
  allPending, countFiles, deleteFiles, fileSize, kindOf, loadFiles, MATERIAL_KINDS, saveStatus, semesterName, tellStudents, timeAgo, VAULT_PAGE,
  type VaultFile, type VaultStatus,
} from '../lib/vault';

type View = VaultStatus | 'storage';
type Decision = 'approve' | 'decline' | 'delete';

/** What can be done with a file, the most likely first. */
const ACTIONS: Record<VaultStatus, [Decision, string][]> = {
  pending: [['approve', 'Approve'], ['decline', 'Decline']],
  approved: [['decline', 'Take down']],
  removal_requested: [['delete', 'Delete'], ['approve', 'Keep']],
  rejected: [['approve', 'Approve'], ['delete', 'Delete']],
};
const EMPTY: Record<VaultStatus, string> = {
  pending: 'Nothing to check. New files appear here first.',
  approved: 'No live files match.',
  removal_requested: 'Nobody asked to remove a file.',
  rejected: 'No declined files match.',
};
const RESULT: Record<Decision, string> = { approve: 'approved', decline: 'declined', delete: 'deleted' };

export function StudyVaultManager() {
  const confirm = useConfirm();
  const { semesters } = useDatabaseOptions();

  const [view, setView] = useState<View>('pending');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [semester, setSemester] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);

  const [files, setFiles] = useState<VaultFile[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<VaultStatus, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);

  const status = view === 'storage' ? null : view;
  const request = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(typed.trim()); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(async (quiet = false) => {
    if (!status) return;
    const mine = ++request.current;
    if (!quiet) setLoading(true);
    try {
      const r = await loadFiles({ status, search, semester, kind }, page);
      if (mine !== request.current) return; // A newer choice is on its way.
      setFiles(r.files);
      setTotal(r.total);
      setFailed(false);
    } catch (e) {
      if (mine !== request.current) return;
      console.error('Vault files:', e);
      setFailed(true);
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [status, search, semester, kind, page]);

  const count = useCallback(() => {
    countFiles().then(setCounts).catch(e => console.error('Vault counts:', e));
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { count(); }, [count]);
  useEffect(() => { setPicked(new Set()); setOpenId(null); }, [status, search, semester, kind, page]);

  // The newest values for `decide`, so the rows do not redraw when they change.
  const now = useRef({ files, total, load, openId });
  now.current = { files, total, load, openId };

  /** Shows the decision at once and saves behind it. Files the server did not
   *  change come back, with the reason. */
  const decide = useCallback(async (chosen: VaultFile[], what: Decision) => {
    if (!chosen.length) return;
    if (what === 'delete') {
      const ok = await confirm({
        title: chosen.length === 1 ? 'Delete this file?' : `Delete ${chosen.length} files?`,
        description: 'It leaves Study Materials for good and cannot be brought back. The student gets a message.',
        confirmText: 'Delete',
      });
      if (!ok) return;
    }

    const ids = new Set(chosen.map(f => f.id));
    const before = now.current.files;
    const rest = before.filter(f => !ids.has(f.id));
    const at = before.findIndex(f => f.id === now.current.openId);
    const next: VaultStatus | null = what === 'approve' ? 'approved' : what === 'decline' ? 'rejected' : null;
    const shift = (moved: VaultFile[], by: 1 | -1) => setCounts(c => {
      if (!c) return c;
      const n = { ...c };
      for (const f of moved) { n[f.status] -= by; if (next) n[next] += by; }
      return n;
    });

    setFiles(rest);
    setTotal(t => Math.max(0, t - (before.length - rest.length)));
    shift(chosen, 1);
    setPicked(new Set());
    // Straight on to the following file when one was open.
    if (now.current.openId && ids.has(now.current.openId)) setOpenId((rest[at] ?? rest[at - 1])?.id ?? null);

    const { done, failure } = next ? await saveStatus([...ids], next) : await deleteFiles([...ids]);
    const saved = chosen.filter(f => done.has(f.id)), lost = chosen.filter(f => !done.has(f.id));

    if (lost.length) {
      if (failure) console.error('Vault decision:', failure);
      shift(lost, -1);
      toast.error(`${lost.length === 1 ? 'One file was' : `${lost.length} files were`} not ${RESULT[what]}. Please try again.`);
    }
    if (saved.length) {
      if (chosen.length > 1) toast.success(`${saved.length} files ${RESULT[what]}`);
      tellStudents(saved, what === 'approve' ? 'approved' : what === 'decline' ? 'rejected' : 'removed').catch(e => {
        console.error('Vault message:', e);
        toast.error('Saved, but the student could not be told.');
      });
    }
    // Bring lost files back, and fill the page up again.
    if (lost.length || (now.current.files.length < 10 && now.current.total > now.current.files.length)) now.current.load(true);
  }, [confirm]);

  const approveAll = async () => {
    setCollecting(true);
    try {
      const all = await allPending();
      const ok = all.length > 0 && await confirm({
        title: `Approve ${all.length === 1 ? 'the waiting file' : `all ${all.length} files`}?`,
        description: 'Every student sees them in the app and on the study site. Each uploader gets one message.',
        confirmText: 'Approve', variant: 'default',
      });
      if (ok) await decide(all, 'approve');
    } catch (e) {
      console.error('Vault approve all:', e);
      toast.error('Could not load the waiting files. Please try again.');
    } finally {
      setCollecting(false);
    }
  };

  const changeKind = useCallback(async (file: VaultFile, to: string) => {
    const stored = MATERIAL_KINDS[to]?.[0] ?? to;
    const put = (v: string | null) => setFiles(l => l.map(f => f.id === file.id ? { ...f, file_type: v } : f));
    put(stored);
    const { data, error } = await supabase.from('study_materials')
      .update({ file_type: stored, updated_at: new Date().toISOString() }).eq('id', file.id).select('id');
    if (error || !data?.length) { put(file.file_type); toast.error('The type was not saved. Please try again.'); }
  }, []);

  const toggle = useCallback((id: string) => setPicked(p => {
    const n = new Set(p);
    if (!n.delete(id)) n.add(id);
    return n;
  }), []);

  const open = useMemo(() => files.find(f => f.id === openId) ?? null, [files, openId]);
  const step = useCallback((by: 1 | -1) => {
    const { files: l, openId: id } = now.current;
    const f = l[l.findIndex(x => x.id === id) + by];
    if (f) setOpenId(f.id);
  }, []);

  const pages = Math.max(1, Math.ceil(total / VAULT_PAGE));
  const filtered = Boolean(search || semester || kind);
  const waiting = counts?.pending ?? 0;
  const pickedFiles = files.filter(f => picked.has(f.id));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vault Moderation"
        sub={!counts ? 'Counting the files' : waiting === 0 ? 'Nothing to check' : waiting === 1 ? '1 file to check' : `${waiting.toLocaleString()} files to check`}
      >
        {view !== 'storage' && (
          <Button variant="secondary" onClick={() => { load(); count(); }} disabled={loading}>
            <RefreshCw className={loading ? 'w-4 h-4 mr-2 animate-spin' : 'w-4 h-4 mr-2'} /> Refresh
          </Button>
        )}
        {view === 'pending' && waiting > 0 && (
          <Button onClick={approveAll} disabled={collecting}>{collecting ? 'Loading' : `Approve all ${waiting.toLocaleString()}`}</Button>
        )}
      </PageHeader>

      <Tabs<View>
        value={view}
        onChange={v => { setView(v); setPage(0); setFiles([]); setTotal(0); }}
        tabs={[
          { id: 'pending', label: 'To check', count: counts?.pending },
          { id: 'approved', label: 'Live', count: counts?.approved },
          { id: 'removal_requested', label: 'Removal requests', count: counts?.removal_requested },
          { id: 'rejected', label: 'Declined', count: counts?.rejected },
          { id: 'storage', label: 'Storage' },
        ]}
      />

      {!status ? <VaultStorage /> : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchField className="w-full sm:w-80" value={typed} onChange={setTyped} placeholder="File, course, teacher or student" />
            <div className="w-44">
              <Select aria-label="Semester" className="h-11 rounded-xl bg-card" value={semester} onChange={e => { setSemester(e.target.value); setPage(0); }}>
                <option value="">All semesters</option>
                {semesters.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </div>
            <div className="w-44">
              <Select aria-label="Type" className="h-11 rounded-xl bg-card" value={kind} onChange={e => { setKind(e.target.value); setPage(0); }}>
                <option value="">All types</option>
                {Object.keys(MATERIAL_KINDS).map(k => <option key={k}>{k}</option>)}
              </Select>
            </div>
          </div>

          {picked.size > 0 && (
            <div className="flex flex-wrap items-center gap-3 px-5 py-3 rounded-2xl bg-accent">
              <span className="font-semibold text-sm mr-auto">{picked.size === 1 ? '1 file picked' : `${picked.size} files picked`}</span>
              {ACTIONS[status].map(([what, label], i) => (
                <Button key={what} size="sm" variant={i === 0 ? (what === 'delete' ? 'destructive' : 'default') : 'outline'} onClick={() => decide(pickedFiles, what)}>{label}</Button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
            </div>
          )}

          <div className="bg-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full md:min-w-[760px] text-left">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b border-border">
                    <th className="pl-4 md:pl-6 pr-3 md:pr-4 py-3.5">
                      <input
                        type="checkbox" aria-label="Pick every file on this page" className="w-4 h-4 accent-primary align-middle"
                        checked={files.length > 0 && picked.size === files.length} disabled={!files.length}
                        onChange={e => setPicked(new Set(e.target.checked ? files.map(f => f.id) : []))}
                      />
                    </th>
                    <th className="py-3.5 font-medium w-full">File</th>
                    <th className="hidden md:table-cell py-3.5 px-4 font-medium w-52">Shared by</th>
                    <th className="hidden md:table-cell py-3.5 px-4 font-medium w-36">Sent</th>
                    <th className="hidden md:table-cell py-3.5 pr-6 w-44" />
                  </tr>
                </thead>
                <tbody className={loading && files.length ? 'opacity-50 transition-opacity' : undefined}>
                  {files.map(f => (
                    <Row key={f.id} file={f} picked={picked.has(f.id)} onToggle={toggle} onOpen={setOpenId} onDecide={decide} />
                  ))}
                  {!files.length && (
                    <tr>
                      <td colSpan={5} className="py-16 text-center text-sm text-muted-foreground">
                        {loading ? 'Loading files' : failed ? (
                          <>The files did not load. <button className="font-semibold text-primary" onClick={() => load()}>Try again</button></>
                        ) : filtered ? 'No file matches. Try another word, semester or type.' : EMPTY[status]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {total > VAULT_PAGE && (
              <div className="flex items-center justify-between gap-3 px-6 py-3 border-t border-border text-sm text-muted-foreground">
                <span>{(page * VAULT_PAGE + 1).toLocaleString()} to {(page * VAULT_PAGE + files.length).toLocaleString()} of {total.toLocaleString()}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)}>Previous</Button>
                  <Button size="sm" variant="secondary" disabled={page >= pages - 1 || loading} onClick={() => setPage(p => p + 1)}>Next</Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {open && <Preview file={open} onClose={() => setOpenId(null)} onStep={step} onDecide={decide} onKind={changeKind} />}
    </div>
  );
}

/** Drawn again only when this file or its tick changes. */
const Row = memo(function Row({ file, picked, onToggle, onOpen, onDecide }: {
  file: VaultFile; picked: boolean; onToggle: (id: string) => void; onOpen: (id: string) => void; onDecide: (f: VaultFile[], what: Decision) => void;
}) {
  const actions = ACTIONS[file.status].map(([what, label], i) => (
    <button
      key={what} onClick={() => onDecide([file], what)}
      className={`h-9 px-2.5 text-sm font-semibold hover:underline ${what === 'delete' ? 'text-destructive' : i === 0 && what === 'approve' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
    >
      {label}
    </button>
  ));
  return (
    <tr className={`border-b border-border last:border-0 hover:bg-muted/40 ${picked ? 'bg-accent/50' : ''}`}>
      <td className="pl-4 md:pl-6 pr-3 md:pr-4 py-3 align-top md:align-middle">
        <input type="checkbox" checked={picked} onChange={() => onToggle(file.id)} aria-label={`Pick ${file.file_name}`} className="w-4 h-4 accent-primary align-middle" />
      </td>
      <td className="py-3 pr-4 md:pr-0 max-w-0 w-full">
        <button onClick={() => onOpen(file.id)} className="flex items-center gap-3 w-full text-left group" title="See the file">
          <CourseCode code={file.course_code} />
          <span className="min-w-0">
            <span className="block font-semibold text-[15px] truncate group-hover:text-primary">{file.file_name}</span>
            <span className="block text-[13px] text-muted-foreground truncate">
              {[kindOf(file.file_type), file.faculty_initial, semesterName(file.semester), fileSize(file.file_size_bytes)].filter(Boolean).join(', ')}
            </span>
          </span>
        </button>
        <div className="md:hidden flex items-center gap-1 mt-1 pl-15">
          <span className="mr-auto text-[13px] text-muted-foreground truncate">{file.profiles?.full_name || 'Unknown'}, {timeAgo(file.created_at)}</span>
          {actions}
        </div>
      </td>
      <td className="hidden md:table-cell py-3 px-4">
        <div className="text-sm truncate max-w-44">{file.profiles?.full_name || 'Unknown'}</div>
        <div className="text-[13px] text-muted-foreground">{file.profiles?.student_id}</div>
      </td>
      <td className="hidden md:table-cell py-3 px-4 text-[13px] text-muted-foreground whitespace-nowrap">{timeAgo(file.created_at)}</td>
      <td className="hidden md:table-cell py-3 pr-6 text-right whitespace-nowrap">{actions}</td>
    </tr>
  );
});

/** The file itself, with the decision under it. A, D and the arrow keys work. */
function Preview({ file, onClose, onStep, onDecide, onKind }: {
  file: VaultFile; onClose: () => void; onStep: (by: 1 | -1) => void; onDecide: (f: VaultFile[], what: Decision) => void; onKind: (f: VaultFile, kind: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, [file.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('select, input, textarea, [role="dialog"]:not([data-vault])')) return;
      const can = (w: Decision) => ACTIONS[file.status].some(([a]) => a === w);
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') onStep(1);
      else if (e.key === 'ArrowLeft') onStep(-1);
      else if (e.key.toLowerCase() === 'a' && can('approve')) onDecide([file], 'approve');
      else if (e.key.toLowerCase() === 'd' && can('decline')) onDecide([file], 'decline');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, onClose, onStep, onDecide]);

  const kind = kindOf(file.file_type);
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
      <div
        ref={box} tabIndex={-1} role="dialog" aria-modal="true" data-vault aria-label={file.file_name}
        className="bg-popover rounded-2xl w-full max-w-5xl h-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden outline-none" onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-4 px-6 py-4">
          <CourseCode code={file.course_code} />
          <div className="min-w-0 mr-auto">
            <h2 className="font-semibold text-[17px] truncate" title={file.file_name}>{file.file_name}</h2>
            <p className="text-[13px] text-muted-foreground truncate">
              {[file.profiles?.full_name || 'Unknown', file.faculty_initial && `teacher ${file.faculty_initial}`, semesterName(file.semester), fileSize(file.file_size_bytes), timeAgo(file.created_at)].filter(Boolean).join(', ')}
            </p>
          </div>
          <a
            href={`https://drive.google.com/file/d/${encodeURIComponent(file.drive_file_id)}/view`} target="_blank" rel="noopener noreferrer"
            className="hidden sm:flex items-center gap-1.5 text-sm font-semibold text-primary whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" /> Open in Drive
          </a>
          <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>
        <iframe
          key={file.id} title="The file" src={`https://drive.google.com/file/d/${encodeURIComponent(file.drive_file_id)}/preview`}
          className="flex-1 w-full border-0 bg-muted" allow="autoplay"
        />
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <div className="w-48 mr-auto">
            <Select aria-label="Type of file" className="rounded-xl" value={kind} onChange={e => onKind(file, e.target.value)}>
              {!(kind in MATERIAL_KINDS) && <option>{kind}</option>}
              {Object.keys(MATERIAL_KINDS).map(k => <option key={k}>{k}</option>)}
            </Select>
          </div>
          {[...ACTIONS[file.status]].reverse().map(([what, label]) => (
            <Button key={what} variant={what === 'approve' ? 'default' : what === 'delete' ? 'destructive' : 'secondary'} onClick={() => onDecide([file], what)}>{label}</Button>
          ))}
        </div>
      </div>
    </div>
  );
}
