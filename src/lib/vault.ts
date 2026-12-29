import { supabase } from './supabase';
import type { StudyMaterial } from '../types';

export type VaultStatus = StudyMaterial['status'];
export type VaultFile = Pick<StudyMaterial,
  'id' | 'uploader_id' | 'file_name' | 'file_size_bytes' | 'created_at' | 'course_code' | 'faculty_initial' |
  'semester' | 'file_type' | 'status' | 'drive_file_id' | 'profiles'>;
export interface VaultFilter { status: VaultStatus; search: string; semester: string; kind: string }

export const VAULT_PAGE = 25;
export const VAULT_STATUSES: VaultStatus[] = ['pending', 'approved', 'removal_requested', 'rejected'];

/** Every kind of material with all the names it is stored under (older uploads
 *  used other names). The first is the one that is saved. The same as the app. */
export const MATERIAL_KINDS: Record<string, string[]> = {
  'Mid questions': ['Mid Question', 'Mid Questions'],
  'Final questions': ['Final Question', 'Final Questions'],
  'Quiz questions': ['Quiz Questions'],
  'Slides': ['Slide'],
  'Lecture notes': ['Lecture Notes'],
  'Book': ['Book'],
  'Lab manual': ['Lab Manual'],
  'Lab report': ['Lab Report'],
  'Assignment': ['Assignment Solution', 'Assignment'],
  'Project': ['Project Report', 'Project'],
  'Term paper': ['Term Paper'],
  'Course outline': ['Course Outline', 'Syllabus'],
  'Class handout': ['Class Handout'],
  'Sample code': ['Sample Code'],
  'Cheat sheet': ['Cheat Sheet'],
  'Other': ['Other'],
};
export const kindOf = (stored: string | null) =>
  Object.keys(MATERIAL_KINDS).find(k => MATERIAL_KINDS[k].includes(stored ?? '')) ?? stored ?? 'Other';

const COLUMNS =
  'id, uploader_id, file_name, file_size_bytes, created_at, course_code, faculty_initial, semester, file_type, status, drive_file_id, profiles:uploader_id(full_name, student_id)';

/** One page of files. The server filters, so the search covers every file. */
export async function loadFiles(f: VaultFilter, page: number): Promise<{ files: VaultFile[]; total: number }> {
  let q = supabase.from('study_materials').select(COLUMNS, { count: 'exact' }).eq('status', f.status);
  if (f.semester) q = q.eq('semester', f.semester);
  if (f.kind) q = q.in('file_type', MATERIAL_KINDS[f.kind] ?? [f.kind]);

  const text = f.search.replace(/[,()"\\%*]/g, ' ').trim();
  if (text) {
    const { data: people } = await supabase.from('profiles').select('id')
      .or(`full_name.ilike.%${text}%,student_id.ilike.%${text}%`).limit(50);
    const parts = [`file_name.ilike.%${text}%`, `course_code.ilike.%${text}%`, `faculty_initial.ilike.%${text}%`];
    if (people?.length) parts.push(`uploader_id.in.(${people.map(p => p.id).join(',')})`);
    q = q.or(parts.join(','));
  }

  // The oldest waiting file first; everything else newest first.
  const { data, error, count } = await q
    .order('created_at', { ascending: f.status === 'pending' }).order('id')
    .range(page * VAULT_PAGE, page * VAULT_PAGE + VAULT_PAGE - 1);
  if (error) throw error;
  return { files: (data ?? []) as unknown as VaultFile[], total: count ?? 0 };
}

export async function countFiles(): Promise<Record<VaultStatus, number>> {
  const counts = await Promise.all(VAULT_STATUSES.map(async status => {
    const { count, error } = await supabase.from('study_materials').select('id', { count: 'exact', head: true }).eq('status', status);
    if (error) throw error;
    return [status, count ?? 0] as const;
  }));
  return Object.fromEntries(counts) as Record<VaultStatus, number>;
}

/** Every waiting file, for "Approve all". */
export async function allPending(): Promise<VaultFile[]> {
  const all: VaultFile[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from('study_materials').select(COLUMNS)
      .eq('status', 'pending').order('created_at').order('id').range(from, from + 499);
    if (error) throw error;
    all.push(...((data ?? []) as unknown as VaultFile[]));
    if (!data || data.length < 500) return all;
  }
}

/** Runs `job` for 100 ids at a time (they travel in the address) and returns
 *  the ids the server really changed, also when a later part fails. */
async function inParts(ids: string[], job: (part: string[]) => PromiseLike<{ data: { id: string }[] | null; error: unknown }>) {
  const done = new Set<string>();
  let failure: unknown = null;
  for (let i = 0; i < ids.length && !failure; i += 100) {
    const { data, error } = await job(ids.slice(i, i + 100));
    failure = error;
    data?.forEach(r => done.add(r.id));
  }
  return { done, failure };
}

export const saveStatus = (ids: string[], status: VaultStatus) => inParts(ids, part =>
  supabase.from('study_materials').update({ status, updated_at: new Date().toISOString() }).in('id', part).select('id'));

export const deleteFiles = (ids: string[]) => inParts(ids, part =>
  supabase.from('study_materials').delete().in('id', part).select('id'));

const list = (names: string[]) =>
  names.slice(0, 3).map(n => `"${n}"`).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');

/** One message to each student, however many of their files were decided. */
export async function tellStudents(files: VaultFile[], what: 'approved' | 'rejected' | 'removed'): Promise<void> {
  const byStudent = new Map<string, string[]>();
  for (const f of files) {
    if (f.uploader_id) byStudent.set(f.uploader_id, [...(byStudent.get(f.uploader_id) ?? []), f.file_name]);
  }
  if (!byStudent.size) return;
  const text = {
    approved: (n: string[]) => [n.length === 1 ? 'Your file is approved' : `${n.length} of your files are approved`, `Other students can now see ${list(n)}.`],
    rejected: (n: string[]) => [n.length === 1 ? 'Your file was not approved' : `${n.length} of your files were not approved`, `We checked ${list(n)} and could not add ${n.length === 1 ? 'it' : 'them'} to Study Materials.`],
    removed: (n: string[]) => [n.length === 1 ? 'Your file was removed' : `${n.length} of your files were removed`, `${list(n)} ${n.length === 1 ? 'is' : 'are'} no longer in Study Materials.`],
  }[what];
  const now = new Date().toISOString();
  const { error } = await supabase.from('notifications').insert([...byStudent].map(([user_id, names]) => {
    const [title, body] = text(names);
    return { user_id, title, body, type: 'push_alert', alert_key: `vault_${what}_${user_id}_${crypto.randomUUID()}`, is_dispatched: false, trigger_at: now };
  }));
  if (error) throw error;
}

export function fileSize(bytes: number): string {
  if (!bytes) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const n = bytes / 1024 ** i;
  return `${n >= 100 || i < 2 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (min < 1) return 'just now';
  if (min < 60) return say(min, 'minute');
  if (min < 1440) return say(Math.floor(min / 60), 'hour');
  if (min < 1440 * 30) return say(Math.floor(min / 1440), 'day');
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "Fall 2026" for a stored "fall2026". */
export const semesterName = (code: string | null) =>
  code?.replace(/^([a-z])([a-z]*)\s*(\d{4})$/i, (_, a: string, b: string, y: string) => `${a.toUpperCase()}${b} ${y}`) ?? '';
