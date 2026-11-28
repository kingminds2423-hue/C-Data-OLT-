import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  StickyNote,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  FieldHubState,
  NavTab,
  OnuDevice,
  PersonalShiftNote,
  PersonalWorkCategory,
  PersonalWorkPriority,
  PersonalWorkStatus,
  PersonalWorkTask,
  UserAccountProfile,
} from '../types/olt';
import {
  AppSessionState,
  getInMemoryAuthToken,
  getPersonalWorkUserKey,
  loadLocalPersonalWork,
  loginRegisteredUserAccount,
  saveLocalPersonalWork,
  updateRegisteredUserProfile,
} from '../utils/oltAuth';
import { loadCableAuditRecords, type CableAuditSignoffRecord } from '../utils/opticalCableAuditEngine';
import type { AppTheme } from '../utils/theme';

interface PersonalWorkDashboardViewProps {
  lang: 'en' | 'bn';
  theme: AppTheme;
  session: AppSessionState;
  onUpdateSessionProfile: (profile: Partial<UserAccountProfile>) => void;
  fieldHubState: FieldHubState;
  onus: OnuDevice[];
  customers: CustomerProfile[];
  onNavigateTab: (tab: NavTab) => void;
  onNotify: (msg: string) => void;
}

const WORK_CATEGORIES: PersonalWorkCategory[] = [
  'Fiber Maintenance',
  'Customer Support',
  'Cable Audit',
  'Billing Follow-up',
  'OLT Config',
  'General',
];

const ROLE_OPTIONS = [
  'Operator',
  'Technician',
  'Network Engineer',
  'Supervisor',
  'Billing Admin',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const PersonalWorkDashboardView: React.FC<PersonalWorkDashboardViewProps> = ({
  lang,
  session,
  onUpdateSessionProfile,
  fieldHubState,
  onus,
  customers,
  onNavigateTab,
  onNotify,
}) => {
  const userKey = useMemo(() => getPersonalWorkUserKey(session), [session]);
  const displayName = session.fullName || session.operatorName || 'Operator';

  const [tasks, setTasks] = useState<PersonalWorkTask[]>(() => loadLocalPersonalWork(userKey).tasks);
  const [notes, setNotes] = useState<PersonalShiftNote[]>(() => loadLocalPersonalWork(userKey).notes);
  const [serverSyncReady, setServerSyncReady] = useState<boolean>(() => Boolean(getInMemoryAuthToken()));
  const [loadingServer, setLoadingServer] = useState(false);

  // Quick re-authentication bar when member reloads browser (Bearer token stays strictly in memory)
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthLoading, setReauthLoading] = useState(false);

  // Profile Editor
  const [editingProfile, setEditingProfile] = useState(false);
  const [profFullName, setProfFullName] = useState(session.fullName || session.operatorName);
  const [profPhone, setProfPhone] = useState(session.staffPhone || '');
  const [profRole, setProfRole] = useState(
    session.accountRole || (session.role === 'staff' ? 'Technician' : session.role === 'admin' ? 'Supervisor' : 'Operator')
  );
  const [profAreaZone, setProfAreaZone] = useState(session.areaZone || 'Bhola Sadar');
  const [profBio, setProfBio] = useState(session.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // New Task Form
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<PersonalWorkCategory>('Fiber Maintenance');
  const [newPriority, setNewPriority] = useState<PersonalWorkPriority>('medium');
  const [newDueDate, setNewDueDate] = useState('');
  const [newRefCode, setNewRefCode] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | PersonalWorkStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Shift Note Input
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Audit records snapshot
  const [auditRecords] = useState<CableAuditSignoffRecord[]>(() => loadCableAuditRecords());

  // Load local data whenever active userKey switches, and hydrate from server if Bearer token is active
  useEffect(() => {
    const local = loadLocalPersonalWork(userKey);
    setTasks(local.tasks);
    setNotes(local.notes);

    const token = getInMemoryAuthToken();
    setServerSyncReady(Boolean(token));
    if (!token) return;

    let cancelled = false;
    setLoadingServer(true);
    fetch('/api/personal-work', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; tasks?: PersonalWorkTask[]; notes?: PersonalShiftNote[] } | null) => {
        if (cancelled || !data?.ok) return;
        const srvTasks = Array.isArray(data.tasks) ? data.tasks : [];
        const srvNotes = Array.isArray(data.notes) ? data.notes : [];
        setTasks(srvTasks);
        setNotes(srvNotes);
        saveLocalPersonalWork(userKey, { tasks: srvTasks, notes: srvNotes });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingServer(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userKey]);

  const syncLocal = (nextTasks: PersonalWorkTask[], nextNotes: PersonalShiftNote[]) => {
    setTasks(nextTasks);
    setNotes(nextNotes);
    saveLocalPersonalWork(userKey, { tasks: nextTasks, notes: nextNotes });
  };

  const handleReauthSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauthPassword) return;
    setReauthLoading(true);
    try {
      const res = await loginRegisteredUserAccount(session.operatorName, reauthPassword);
      if (!res.ok || !res.user) {
        onNotify(res.error || (lang === 'bn' ? 'পাসওয়ার্ড মিলেনি।' : 'Password verification failed.'));
        return;
      }
      setReauthPassword('');
      setServerSyncReady(true);
      onUpdateSessionProfile(res.user);
      const token = getInMemoryAuthToken();
      if (token) {
        const resp = await fetch('/api/personal-work', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          tasks?: PersonalWorkTask[];
          notes?: PersonalShiftNote[];
        } | null;
        if (data?.ok) {
          syncLocal(data.tasks || [], data.notes || []);
        }
      }
      onNotify(
        lang === 'bn'
          ? 'সার্ভার সেশন সক্রিয় হয়েছে — ব্যক্তিগত কাজ সিঙ্ক হয়েছে।'
          : 'Server sync unlocked and refreshed.'
      );
    } finally {
      setReauthLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profFullName.trim()) return;
    setSavingProfile(true);
    try {
      const patch = {
        fullName: profFullName.trim(),
        phone: profPhone.trim(),
        role: profRole,
        areaZone: profAreaZone.trim() || 'Bhola Sadar',
        bio: profBio.trim(),
      };
      if (getInMemoryAuthToken()) {
        const res = await updateRegisteredUserProfile(patch);
        if (res.ok && res.user) {
          onUpdateSessionProfile(res.user);
          setEditingProfile(false);
          onNotify(lang === 'bn' ? 'প্রোফাইল আপডেট হয়েছে।' : 'Profile updated on server.');
          return;
        }
      }
      onUpdateSessionProfile(patch);
      setEditingProfile(false);
      onNotify(lang === 'bn' ? 'প্রোফাইল সংরক্ষিত হয়েছে।' : 'Profile saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreatingTask(true);
    try {
      const token = getInMemoryAuthToken();
      if (token) {
        const resp = await fetch('/api/personal-work', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            title: newTitle.trim(),
            category: newCategory,
            priority: newPriority,
            dueDate: newDueDate.trim(),
            referenceCode: newRefCode.trim(),
            notes: newNotes.trim(),
          }),
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          task?: PersonalWorkTask;
          error?: string;
        } | null;
        if (resp.ok && data?.ok && data.task) {
          syncLocal([data.task, ...tasks], notes);
          setNewTitle('');
          setNewDueDate('');
          setNewRefCode('');
          setNewNotes('');
          onNotify(lang === 'bn' ? 'নতুন ব্যক্তিগত কাজ যোগ করা হয়েছে।' : 'Personal work item added.');
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const localTask: PersonalWorkTask = {
        id: `pw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        userId: userKey,
        title: newTitle.trim(),
        category: newCategory,
        priority: newPriority,
        status: 'pending',
        ...(newDueDate.trim() ? { dueDate: newDueDate.trim() } : {}),
        ...(newRefCode.trim() ? { referenceCode: newRefCode.trim() } : {}),
        notes: newNotes.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: null,
      };
      syncLocal([localTask, ...tasks], notes);
      setNewTitle('');
      setNewDueDate('');
      setNewRefCode('');
      setNewNotes('');
      onNotify(lang === 'bn' ? 'কাজ সংরক্ষিত হয়েছে।' : 'Work item saved.');
    } finally {
      setCreatingTask(false);
    }
  };

  const handleCycleTaskStatus = async (task: PersonalWorkTask) => {
    const nextStatus: PersonalWorkStatus =
      task.status === 'pending'
        ? 'in-progress'
        : task.status === 'in-progress'
        ? 'completed'
        : 'pending';
    const nowIso = new Date().toISOString();
    const optimistic = tasks.map((t) =>
      t.id === task.id
        ? {
            ...t,
            status: nextStatus,
            updatedAt: nowIso,
            completedAt: nextStatus === 'completed' ? nowIso : null,
          }
        : t
    );
    syncLocal(optimistic, notes);

    const token = getInMemoryAuthToken();
    if (token) {
      await fetch(`/api/personal-work/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      }).catch(() => undefined);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    syncLocal(
      tasks.filter((t) => t.id !== taskId),
      notes
    );
    const token = getInMemoryAuthToken();
    if (token) {
      await fetch(`/api/personal-work/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    onNotify(lang === 'bn' ? 'কাজ তালিকা থেকে সরানো হয়েছে।' : 'Work item deleted.');
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setSavingNote(true);
    try {
      const token = getInMemoryAuthToken();
      if (token) {
        const resp = await fetch('/api/personal-notes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text: noteText.trim() }),
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          note?: PersonalShiftNote;
        } | null;
        if (resp.ok && data?.ok && data.note) {
          syncLocal(tasks, [data.note, ...notes]);
          setNoteText('');
          return;
        }
      }
      const localNote: PersonalShiftNote = {
        id: `pnote-${Date.now().toString(36)}`,
        userId: userKey,
        text: noteText.trim(),
        createdAt: new Date().toISOString(),
      };
      syncLocal(tasks, [localNote, ...notes]);
      setNoteText('');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    syncLocal(
      tasks,
      notes.filter((n) => n.id !== noteId)
    );
    const token = getInMemoryAuthToken();
    if (token) {
      await fetch(`/api/personal-notes/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
  };

  // Assigned Field Work Orders matching logged-in user
  const myFieldOrders = useMemo(() => {
    const names = [session.operatorName, session.fullName]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim().toLowerCase());
    return fieldHubState.tasks.filter((t) => {
      if (session.staffId && t.assignedStaffId === session.staffId) return true;
      const assigned = (t.assignedStaffName || '').trim().toLowerCase();
      const creator = (t.createdBy || '').trim().toLowerCase();
      return names.some((n) => (assigned && assigned.includes(n)) || (creator && creator === n));
    });
  }, [fieldHubState.tasks, session.staffId, session.operatorName, session.fullName]);

  // Personal OTDR Audits filtered by user or showing latest 5 team audits
  const myAuditRecords = useMemo(() => {
    const names = [session.operatorName, session.fullName]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim().toLowerCase());
    const mine = auditRecords.filter((r) => {
      const aud = (r.auditorName || '').trim().toLowerCase();
      return names.some((n) => aud === n || aud.includes(n));
    });
    return mine.length > 0 ? mine : auditRecords.slice(0, 5);
  }, [auditRecords, session.operatorName, session.fullName]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.referenceCode || '').toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q)
      );
    });
  }, [tasks, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const active = tasks.length - completed;
    return {
      total,
      active,
      completed,
      fieldOrders: myFieldOrders.length,
    };
  }, [tasks, myFieldOrders.length]);

  const onlineOnuCount = useMemo(
    () => onus.filter((o) => o.status === 'Online' && o.active).length,
    [onus]
  );

  return (
    <div className="space-y-4">
      {/* Re-authenticate prompt for member sessions after page refresh */}
      {session.role === 'member' && !serverSyncReady && (
        <form
          onSubmit={handleReauthSync}
          className="rounded-xl bg-[#181242] border border-cyan-500/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="text-xs text-slate-200 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'পেজ রিলোড হয়েছে — ক্লাউড সার্ভারে ব্যক্তিগত কাজ সিঙ্ক করতে আপনার পাসওয়ার্ড দিন (অফলাইন কাজ নিচে দৃশ্যমান):'
                : 'Page reloaded — enter your password to re-enable live server sync for personal tasks:'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="password"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder={lang === 'bn' ? 'পাসওয়ার্ড' : 'Password'}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={reauthLoading || !reauthPassword}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              {reauthLoading ? '...' : lang === 'bn' ? 'সিঙ্ক চালু করুন' : 'Unlock Sync'}
            </button>
          </div>
        </form>
      )}

      {/* Profile & Account Header Card */}
      <section className="rounded-2xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center text-white font-bold text-lg shrink-0 shadow-lg">
              {getInitials(displayName)}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-white truncate">
                  {displayName}
                </h1>
                <span className="text-xs font-mono text-cyan-300">
                  @{session.operatorName}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-medium text-cyan-200">
                  {session.accountRole || (session.role === 'staff' ? 'Field Staff' : session.role === 'admin' ? 'System Admin' : 'Operator')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9E97C8]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{session.areaZone || 'Bhola Sadar'}</span>
                </span>
                {session.staffPhone && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Phone className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{session.staffPhone}</span>
                  </span>
                )}
                {session.email && (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-violet-400" />
                    <span>{session.email}</span>
                  </span>
                )}
                {session.createdAt && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {lang === 'bn' ? 'যোগদান:' : 'Joined:'}{' '}
                      {new Date(session.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                )}
              </div>

              {session.bio && (
                <p className="text-xs text-slate-300 pt-0.5">{session.bio}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setProfFullName(session.fullName || session.operatorName);
                setProfPhone(session.staffPhone || '');
                setProfRole(
                  session.accountRole || (session.role === 'staff' ? 'Technician' : session.role === 'admin' ? 'Supervisor' : 'Operator')
                );
                setProfAreaZone(session.areaZone || 'Bhola Sadar');
                setProfBio(session.bio || '');
                setEditingProfile((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#110C2E] hover:bg-[#1E174A] border border-[#342B75] text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
              <span>{lang === 'bn' ? 'প্রোফাইল এডিট' : 'Edit Profile'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('overview')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>
                {lang === 'bn'
                  ? `লাইভ OLT (${onlineOnuCount}/${onus.length})`
                  : `Live OLT (${onlineOnuCount}/${onus.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* Inline Edit Profile Drawer */}
        {editingProfile && (
          <form
            onSubmit={handleSaveProfile}
            className="mt-4 pt-4 border-t border-[#2C2366] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs"
          >
            <label className="space-y-1">
              <span className="block text-[#9E97C8]">
                {lang === 'bn' ? 'পুরো নাম (Full Name)' : 'Full Name'}
              </span>
              <input
                type="text"
                required
                value={profFullName}
                onChange={(e) => setProfFullName(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[#9E97C8]">
                {lang === 'bn' ? 'মোবাইল নম্বর' : 'Phone'}
              </span>
              <input
                type="tel"
                value={profPhone}
                onChange={(e) => setProfPhone(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[#9E97C8]">
                {lang === 'bn' ? 'পদবি / দায়িত্ব' : 'Role'}
              </span>
              <select
                value={profRole}
                onChange={(e) => setProfRole(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[#9E97C8]">
                {lang === 'bn' ? 'এলাকা / জোন' : 'Area Zone'}
              </span>
              <input
                type="text"
                value={profAreaZone}
                onChange={(e) => setProfAreaZone(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1 sm:col-span-2 lg:col-span-3">
              <span className="block text-[#9E97C8]">
                {lang === 'bn' ? 'শিফট / কাজের বিবরণ' : 'Shift Summary / Bio'}
              </span>
              <input
                type="text"
                value={profBio}
                onChange={(e) => setProfBio(e.target.value)}
                placeholder={lang === 'bn' ? 'যেমন: সকাল ৯টা - বিকাল ৫টা PON1 ও বাপ্তা এলাকা দায়িত্ব' : 'e.g. Morning shift fiber splicing & PON maintenance'}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </label>
            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="px-3 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
              >
                {lang === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingProfile ? '...' : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 4 Personal KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#9E97C8]">
              {lang === 'bn' ? 'মোট ব্যক্তিগত কাজ' : 'Total Personal Tasks'}
            </div>
            <div className="text-2xl font-bold text-white tabular-nums mt-1">{kpis.total}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-300">
            <ClipboardList className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#9E97C8]">
              {lang === 'bn' ? 'চলমান / বাকি কাজ' : 'Active / Pending'}
            </div>
            <div className="text-2xl font-bold text-amber-300 tabular-nums mt-1">{kpis.active}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#9E97C8]">
              {lang === 'bn' ? 'সম্পন্ন কাজ' : 'Completed Tasks'}
            </div>
            <div className="text-2xl font-bold text-emerald-300 tabular-nums mt-1">
              {kpis.completed}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-[#9E97C8]">
              {lang === 'bn' ? 'আমার ফিল্ড ওয়ার্ক অর্ডার' : 'My Field Work Orders'}
            </div>
            <div className="text-2xl font-bold text-violet-300 tabular-nums mt-1">
              {kpis.fieldOrders}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/35 flex items-center justify-center text-violet-300">
            <Wrench className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Split Grid: Left Personal Task Board (7 cols) + Right Shift Notes & Assigned Work (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT 7 COLS: Personal Work Checklist Manager */}
        <section className="xl:col-span-7 rounded-2xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-cyan-400" />
                <span>
                  {lang === 'bn' ? 'আমার ব্যক্তিগত কাজের তালিকা' : 'My Personal Work Tracker'}
                </span>
              </h2>
              <p className="text-xs text-[#9E97C8]">
                {lang === 'bn'
                  ? 'নতুন কাজ যোগ করুন, স্ট্যাটাস আপডেট করুন এবং আপনার শিফট ট্র্যাক করুন'
                  : 'Create personal tasks, track repair checklists, and update work progress'}
              </p>
            </div>
            {loadingServer && (
              <span className="inline-flex items-center gap-1 text-xs text-cyan-300 font-mono">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Syncing...
              </span>
            )}
          </div>

          {/* Add New Personal Task Form */}
          <form
            onSubmit={handleCreateTask}
            className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-3.5 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'নতুন কাজের শিরোনাম লিখুন (যেমন: PON2 স্প্লিটার ১:৮ সিগন্যাল চেক)'
                    : 'Enter new work task title (e.g. Audit PON2 TJ box splice loss)'
                }
                className="sm:col-span-7 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as PersonalWorkCategory)}
                className="sm:col-span-3 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              >
                {WORK_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as PersonalWorkPriority)}
                className="sm:col-span-2 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              >
                <option value="high">{lang === 'bn' ? 'জরুরি' : 'High'}</option>
                <option value="medium">{lang === 'bn' ? 'মাঝারি' : 'Medium'}</option>
                <option value="low">{lang === 'bn' ? 'সাধারণ' : 'Low'}</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={newRefCode}
                onChange={(e) => setNewRefCode(e.target.value)}
                placeholder={lang === 'bn' ? 'কাস্টমার কোড / PON (ঐচ্ছিক)' : 'Ref: CID / PON (optional)'}
                className="sm:col-span-4 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
              <input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="sm:col-span-3 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder={lang === 'bn' ? 'সংক্ষিপ্ত নোট (ঐচ্ছিক)' : 'Brief notes (optional)'}
                className="sm:col-span-3 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={creatingTask}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'যোগ করুন' : 'Add'}</span>
              </button>
            </div>
          </form>

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', 'pending', 'in-progress', 'completed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                    statusFilter === st
                      ? 'bg-cyan-600 text-white'
                      : 'bg-[#110C2E] border border-[#2A2260] text-[#9E97C8] hover:text-white'
                  }`}
                >
                  {st === 'all'
                    ? lang === 'bn'
                      ? 'সবগুলো'
                      : 'All'
                    : st === 'pending'
                    ? lang === 'bn'
                      ? 'বাকি'
                      : 'Pending'
                    : st === 'in-progress'
                    ? lang === 'bn'
                      ? 'চলমান'
                      : 'In Progress'
                    : lang === 'bn'
                    ? 'সম্পন্ন'
                    : 'Completed'}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'bn' ? 'কাজ খুঁজুন...' : 'Search tasks...'}
                className="w-full rounded-lg bg-[#110C2E] border border-[#2A2260] pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Task List */}
          <div className="space-y-2">
            {filteredTasks.length === 0 ? (
              <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-6 text-center text-xs text-[#9E97C8]">
                {lang === 'bn'
                  ? 'কোনো ব্যক্তিগত কাজ পাওয়া যায়নি। ওপরের ফর্ম থেকে নতুন কাজ যোগ করুন।'
                  : 'No personal tasks match your filter. Add a new task above to start tracking.'}
              </div>
            ) : (
              filteredTasks.map((task) => {
                const statusClass =
                  task.status === 'completed'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : task.status === 'in-progress'
                    ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-300';
                const priorityClass =
                  task.priority === 'high'
                    ? 'text-rose-300'
                    : task.priority === 'low'
                    ? 'text-slate-400'
                    : 'text-amber-300';

                return (
                  <div
                    key={task.id}
                    className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            task.status === 'completed'
                              ? 'line-through text-slate-400'
                              : 'text-white'
                          }`}
                        >
                          {task.title}
                        </span>
                        <span className="text-[10.5px] font-mono text-cyan-300">
                          {task.category}
                        </span>
                        <span className={`text-[10.5px] font-mono uppercase ${priorityClass}`}>
                          {task.priority}
                        </span>
                      </div>
                      {(task.referenceCode || task.dueDate || task.notes) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#9E97C8]">
                          {task.referenceCode && (
                            <span className="font-mono text-slate-300">
                              Ref: {task.referenceCode}
                            </span>
                          )}
                          {task.dueDate && (
                            <span className="font-mono tabular-nums">Due: {task.dueDate}</span>
                          )}
                          {task.notes && <span className="truncate max-w-md">{task.notes}</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCycleTaskStatus(task)}
                        title={lang === 'bn' ? 'স্ট্যাটাস পরিবর্তন করতে ক্লিক করুন' : 'Click to cycle status'}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${statusClass}`}
                      >
                        {task.status === 'completed'
                          ? lang === 'bn'
                            ? 'সম্পন্ন'
                            : 'Completed'
                          : task.status === 'in-progress'
                          ? lang === 'bn'
                            ? 'চলমান'
                            : 'In Progress'
                          : lang === 'bn'
                          ? 'বাকি'
                          : 'Pending'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task.id)}
                        aria-label="Delete task"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT 5 COLS: Shift Notes, Assigned Field Orders & OTDR Audits */}
        <div className="xl:col-span-5 space-y-4">
          {/* Quick Daily Shift Notes */}
          <section className="rounded-2xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <StickyNote className="w-4 h-4 text-amber-400" />
              <span>{lang === 'bn' ? 'দৈনিক কাজের নোট / শিফট লগ' : 'Daily Work & Shift Notes'}</span>
            </h2>

            <form onSubmit={handleAddNote} className="flex items-center gap-2">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'আজকের কাজের সংক্ষিপ্ত নোট লিখুন...'
                    : 'Write a quick shift log note...'
                }
                className="flex-1 min-w-0 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={savingNote || !noteText.trim()}
                className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                {lang === 'bn' ? 'সেভ' : 'Save'}
              </button>
            </form>

            <div className="space-y-1.5 max-h-52 overflow-y-auto">
              {notes.length === 0 ? (
                <div className="text-xs text-[#9E97C8] py-2">
                  {lang === 'bn' ? 'এখনো কোনো শিফট নোট নেই।' : 'No shift notes recorded yet.'}
                </div>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg bg-[#110C2E] border border-[#2A2260] px-3 py-2 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-slate-200 break-words">{n.text}</p>
                      <span className="text-[10px] font-mono text-[#9E97C8] tabular-nums">
                        {new Date(n.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(n.id)}
                      aria-label="Delete note"
                      className="p-1 rounded text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Assigned Field Work Orders */}
          <section className="rounded-2xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Wrench className="w-4 h-4 text-emerald-400" />
                <span>
                  {lang === 'bn' ? 'আমার অ্যাসাইনকৃত ফিল্ড কাজ' : 'My Assigned Field Orders'}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('field-staff')}
                className="text-xs text-cyan-300 hover:underline font-medium cursor-pointer"
              >
                {lang === 'bn' ? 'ফিল্ড হাব খুলুন →' : 'Open Field Hub →'}
              </button>
            </div>

            {myFieldOrders.length === 0 ? (
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 text-xs text-[#9E97C8]">
                {lang === 'bn'
                  ? `বর্তমানে ${displayName}-এর নামে কোনো পেন্ডিং ফিল্ড টিকিট অ্যাসাইন করা নেই। (${customers.length} কাস্টমার সিস্টেমে সংযুক্ত)`
                  : `No field tickets currently assigned to ${displayName}. (${customers.length} customers active)`}
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {myFieldOrders.slice(0, 6).map((order) => (
                  <div
                    key={order.id}
                    className="rounded-lg bg-[#110C2E] border border-[#2A2260] px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white truncate">{order.title}</span>
                      <span className="text-[10.5px] font-mono text-cyan-300 shrink-0">
                        {order.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9E97C8] truncate">
                      {order.areaZone} · {order.address}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Personal / Recent Cable Audit Signoffs */}
          <section className="rounded-2xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span>
                  {lang === 'bn' ? 'অপটিক্যাল ক্যাবল অডিট রেকর্ড' : 'Recent OTDR Audit Signoffs'}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('cable-auditor')}
                className="text-xs text-cyan-300 hover:underline font-medium cursor-pointer"
              >
                {lang === 'bn' ? 'অডিটর খুলুন →' : 'Open Auditor →'}
              </button>
            </div>

            {myAuditRecords.length === 0 ? (
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 text-xs text-[#9E97C8]">
                {lang === 'bn'
                  ? 'কোনো OTDR ক্যাবল অডিট রেকর্ড এখনো সংরক্ষিত হয়নি।'
                  : 'No OTDR audit records saved yet.'}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {myAuditRecords.slice(0, 5).map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-lg bg-[#110C2E] border border-[#2A2260] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">
                        {rec.onuName} ({rec.ponPortId})
                      </div>
                      <div className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums">
                        {rec.wavelengthNm}nm · {rec.distanceKm.toFixed(2)} km · {rec.auditorName}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold shrink-0 ${
                        rec.verdict === 'PASS'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : rec.verdict === 'WARN'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {rec.verdict}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
