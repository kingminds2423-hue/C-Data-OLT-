import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type {
  CompanyProfileSettings,
  PortalPermissionKey,
  TeamMemberProfile,
  TeamRoleType,
} from '../types/olt';
import {
  ALL_PORTALS_ENABLED,
  getRoleDefaultDesignationBn,
  PORTAL_PERMISSION_META,
  resizeProfileImageFile,
  sanitizeTeamMemberProfile,
} from '../utils/orgProfileStore';
import {
  AppSessionState,
  loginRegisteredUserAccount,
  verifyOltAppCredentials,
} from '../utils/oltAuth';

interface ProfileSettingsModalProps {
  open: boolean;
  onClose: () => void;
  lang: 'en' | 'bn';
  companySettings: CompanyProfileSettings;
  onSaveCompanySettings: (next: CompanyProfileSettings) => void;
  teamProfiles: TeamMemberProfile[];
  onSaveTeamProfiles: (next: TeamMemberProfile[]) => void;
  activeProfile: TeamMemberProfile;
  authSession: AppSessionState;
  onSwitchActiveProfile: (profile: TeamMemberProfile, options?: { viaAdminPreview?: boolean }) => void;
  onNotify: (msg: string) => void;
  initialTab?: ModalTab;
}

type ModalTab = 'my-profile' | 'company-info' | 'role-access' | 'switch-account';

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  open,
  onClose,
  lang,
  companySettings,
  onSaveCompanySettings,
  teamProfiles,
  onSaveTeamProfiles,
  activeProfile,
  authSession,
  onSwitchActiveProfile,
  onNotify,
  initialTab = 'my-profile',
}) => {
  const isAdmin = authSession.role === 'admin' && activeProfile.role === 'admin';
  const isBn = lang === 'bn';

  const [tab, setTab] = useState<ModalTab>(initialTab);

  // Company Settings form state
  const [companyDraft, setCompanyDraft] = useState<CompanyProfileSettings>(companySettings);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // My Profile quick edit state
  const [myName, setMyName] = useState(activeProfile.fullName);
  const [myPhone, setMyPhone] = useState(activeProfile.phone);
  const [myGmail, setMyGmail] = useState(activeProfile.gmail);
  const [myArea, setMyArea] = useState(activeProfile.areaZone);
  const [myBio, setMyBio] = useState(activeProfile.bio);
  const [myAvatar, setMyAvatar] = useState(activeProfile.avatarDataUrl);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Admin Team Role Manager state
  const [roleFilter, setRoleFilter] = useState<'all' | TeamRoleType>('all');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [memberDraft, setMemberDraft] = useState<TeamMemberProfile>(() =>
    sanitizeTeamMemberProfile({ role: 'staff', fullName: '', username: '' })
  );
  const [memberPassword, setMemberPassword] = useState('');
  const [savingMember, setSavingMember] = useState(false);

  // Profile Switch / Credential Login state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setCompanyDraft(companySettings);
    setMyName(activeProfile.fullName);
    setMyPhone(activeProfile.phone);
    setMyGmail(activeProfile.gmail);
    setMyArea(activeProfile.areaZone);
    setMyBio(activeProfile.bio);
    setMyAvatar(activeProfile.avatarDataUrl);
    setLoginError(null);
  }, [open, initialTab, companySettings, activeProfile]);

  const filteredProfiles = useMemo(() => {
    if (roleFilter === 'all') return teamProfiles;
    return teamProfiles.filter((p) => p.role === roleFilter);
  }, [teamProfiles, roleFilter]);

  if (!open) return null;

  const handleUploadLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isAdmin) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await resizeProfileImageFile(file, 160);
      setCompanyDraft((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      onNotify(isBn ? 'কোম্পানির লোগো প্রস্তুত হয়েছে — Save চাপুন।' : 'Company logo ready — click Save.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleUploadAvatarFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'self' | 'member-form'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const dataUrl = await resizeProfileImageFile(file, 192);
      if (target === 'self') {
        setMyAvatar(dataUrl);
      } else {
        setMemberDraft((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
      }
      onNotify(isBn ? 'প্রোফাইল ছবি আপলোড হয়েছে।' : 'Profile photo updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveSelfProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify(
        isBn
          ? 'Staff এবং Share Partner প্রোফাইলের তথ্য শুধুমাত্র Admin পরিবর্তন করতে পারবেন।'
          : 'Only Admin can modify profile records.'
      );
      return;
    }
    const updated = sanitizeTeamMemberProfile({
      ...activeProfile,
      fullName: myName.trim() || activeProfile.fullName,
      phone: myPhone.trim(),
      gmail: myGmail.trim(),
      areaZone: myArea.trim() || activeProfile.areaZone,
      bio: myBio.trim(),
      avatarDataUrl: myAvatar,
      updatedAt: new Date().toISOString(),
    });
    const nextList = teamProfiles.map((p) => (p.id === updated.id ? updated : p));
    onSaveTeamProfiles(nextList);
    onSwitchActiveProfile(updated, { viaAdminPreview: true });
    onNotify(isBn ? 'আপনার প্রোফাইল সংরক্ষণ করা হয়েছে।' : 'Profile saved.');
  };

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('শুধুমাত্র Admin কোম্পানির তথ্য আপডেট করতে পারবেন।');
      return;
    }
    const clean: CompanyProfileSettings = {
      companyName: companyDraft.companyName.trim() || 'DIP BHOLA NETWORK',
      directorName: companyDraft.directorName.trim() || 'Zahidul Islam',
      logoDataUrl: companyDraft.logoDataUrl.trim(),
      address: companyDraft.address.trim() || 'Bhola Sadar',
      mobile: companyDraft.mobile.trim(),
      gmail: companyDraft.gmail.trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: activeProfile.fullName || 'Admin',
    };
    onSaveCompanySettings(clean);
    onNotify(isBn ? 'কোম্পানির তথ্য Top Bar-এ সংরক্ষিত হয়েছে।' : 'Company info updated in Top Bar.');
  };

  const openCreateMember = (role: TeamRoleType) => {
    setEditingMemberId(null);
    setMemberPassword('');
    setMemberDraft(
      sanitizeTeamMemberProfile({
        id: `profile-${role}-${Date.now().toString(36)}`,
        role,
        fullName: '',
        username: `${role === 'share_partner' ? 'partner' : role}_${Math.floor(10 + Math.random() * 89)}`,
        designationBn: getRoleDefaultDesignationBn(role),
        sharePercent: role === 'share_partner' ? 20 : undefined,
        allowedPortals:
          role === 'admin'
            ? { ...ALL_PORTALS_ENABLED }
            : {
                billing: true,
                olt: true,
                fiberAuditor: true,
                complaints: true,
                sfp: true,
                otherPortals: role === 'share_partner',
              },
        canViewFinancials: role === 'share_partner' || role === 'admin',
        canSearchDetails: true,
        canEditPortals: role === 'admin',
      })
    );
    setMemberFormOpen(true);
  };

  const openEditMember = (member: TeamMemberProfile) => {
    setEditingMemberId(member.id);
    setMemberPassword('');
    setMemberDraft({
      ...member,
      allowedPortals: { ...member.allowedPortals },
    });
    setMemberFormOpen(true);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!memberDraft.fullName.trim() || !memberDraft.username.trim()) {
      onNotify(isBn ? 'নাম এবং Username অবশ্যই দিতে হবে।' : 'Name and Username are required.');
      return;
    }
    setSavingMember(true);
    try {
      const sanitized = sanitizeTeamMemberProfile({
        ...memberDraft,
        updatedAt: new Date().toISOString(),
      });

      if (memberPassword.trim().length >= 4) {
        const resp = await fetch('/api/org/provision-member', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorRole: 'admin',
            username: sanitized.username,
            fullName: sanitized.fullName,
            email: sanitized.gmail,
            phone: sanitized.phone,
            role:
              sanitized.role === 'admin'
                ? 'Operator'
                : sanitized.role === 'share_partner'
                ? 'Share Partner'
                : 'Staff',
            areaZone: sanitized.areaZone,
            password: memberPassword.trim(),
          }),
        });
        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: string };
          onNotify(errData.error || 'পাসওয়ার্ড সংরক্ষণ করা যায়নি।');
        }
      }

      const exists = teamProfiles.some((p) => p.id === sanitized.id);
      const next = exists
        ? teamProfiles.map((p) => (p.id === sanitized.id ? sanitized : p))
        : [...teamProfiles, sanitized];
      onSaveTeamProfiles(next);
      if (sanitized.id === activeProfile.id) {
        onSwitchActiveProfile(sanitized, { viaAdminPreview: true });
      }
      setMemberFormOpen(false);
      setEditingMemberId(null);
      setMemberPassword('');
      onNotify(
        exists
          ? `${sanitized.fullName} প্রোফাইল ও পারমিশন আপডেট হয়েছে।`
          : `${sanitized.fullName} (${sanitized.designationBn}) প্রোফাইল তৈরি হয়েছে।`
      );
    } finally {
      setSavingMember(false);
    }
  };

  const handleDeleteMember = (member: TeamMemberProfile) => {
    if (!isAdmin) return;
    if (member.id === activeProfile.id || member.id === 'profile-admin-primary') {
      onNotify('প্রধান বা সক্রিয় Admin প্রোফাইল মুছে ফেলা যাবে না।');
      return;
    }
    onSaveTeamProfiles(teamProfiles.filter((p) => p.id !== member.id));
    onNotify(`${member.fullName} প্রোফাইল মুছে ফেলা হয়েছে।`);
  };

  const handleCredentialSwitchLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const uname = loginUsername.trim().toLowerCase();
    if (!uname || !loginPassword) {
      setLoginError('Username এবং Password দিন।');
      return;
    }
    setLoggingIn(true);
    try {
      // 1. Check Admin local credentials first
      const adminCheck = await verifyOltAppCredentials(uname, loginPassword);
      if (adminCheck.valid) {
        const adminProfile =
          teamProfiles.find((p) => p.role === 'admin' && p.username.toLowerCase() === uname) ||
          teamProfiles.find((p) => p.role === 'admin') ||
          activeProfile;
        onSwitchActiveProfile(adminProfile, { viaAdminPreview: true });
        onNotify(`${adminProfile.fullName} (পরিচালক / এডমিন) হিসেবে সাইন-ইন সম্পন্ন।`);
        onClose();
        return;
      }

      // 2. Check registered Staff / Share Partner / Operator accounts via Express scrypt auth
      const apiRes = await loginRegisteredUserAccount(uname, loginPassword);
      if (apiRes.ok && apiRes.user) {
        const matched = teamProfiles.find(
          (p) =>
            p.username.toLowerCase() === apiRes.user!.username.toLowerCase() ||
            (apiRes.user!.email && p.gmail.toLowerCase() === apiRes.user!.email.toLowerCase())
        );
        const targetProfile =
          matched ||
          sanitizeTeamMemberProfile({
            id: apiRes.user.id,
            fullName: apiRes.user.fullName,
            username: apiRes.user.username,
            role:
              apiRes.user.role === 'Share Partner'
                ? 'share_partner'
                : apiRes.user.role === 'Operator' || apiRes.user.role === 'Billing Admin'
                ? 'admin'
                : 'staff',
            phone: apiRes.user.phone,
            gmail: apiRes.user.email,
            areaZone: apiRes.user.areaZone,
            bio: apiRes.user.bio || '',
          });
        if (!targetProfile.active) {
          setLoginError('এই প্রোফাইলটি বর্তমানে নিষ্ক্রিয় করা আছে। Admin-এর সাথে যোগাযোগ করুন।');
          return;
        }
        onSwitchActiveProfile(targetProfile);
        onNotify(`${targetProfile.fullName} (${targetProfile.designationBn}) হিসেবে প্রবেশ করেছেন।`);
        onClose();
        return;
      }

      setLoginError(apiRes.error || 'ইউজারনেম বা পাসওয়ার্ড মেলেনি।');
    } finally {
      setLoggingIn(false);
    }
  };

  const avatarInitials = (activeProfile.fullName || 'ZI')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[#0B1224] border border-slate-700/80 shadow-2xl overflow-hidden text-slate-100">
        {/* Modal Header (Matched to Screenshot Style) */}
        <div className="px-4 sm:px-6 py-4 bg-[#080D1A] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative shrink-0">
              <div className="w-12 h-12 rounded-full ring-2 ring-[#00D4FF] bg-slate-800 overflow-hidden flex items-center justify-center text-sm font-bold text-cyan-300">
                {activeProfile.avatarDataUrl ? (
                  <img
                    src={activeProfile.avatarDataUrl}
                    alt={activeProfile.fullName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{avatarInitials || 'U'}</span>
                )}
              </div>
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-sidebar)]"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  {activeProfile.fullName}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    isAdmin
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                      : activeProfile.role === 'share_partner'
                      ? 'bg-violet-500/20 text-violet-200 border border-violet-400/40'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                  }`}
                >
                  {isAdmin ? <ShieldCheck className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {activeProfile.designationBn}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {isAdmin
                  ? isBn
                    ? 'পূর্ণ এডমিন নিয়ন্ত্রণ · কোম্পানির তথ্য, স্টাফ ও শেয়ার পার্টনার অ্যাক্সেস নির্ধারণ করতে পারবেন'
                    : 'Full Admin Control · Manage Company Info, Staff & Share Partner portal permissions'
                  : isBn
                  ? 'Search & Read-Only মোড · অনুমোদিত পোর্টাল সার্চ করে সমস্যা সমাধান করতে পারবেন (Edit/Delete বন্ধ)'
                  : 'Search & Read-Only View · Search permitted portals to troubleshoot (Edit/Delete locked)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Profile Settings"
            className="p-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 pt-3 bg-[#090F1E] border-b border-slate-800 flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('my-profile')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'my-profile'
                ? 'border-[#00D4FF] text-[#00D4FF] bg-[#0B1224]'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <UserCog className="w-3.5 h-3.5" />
            <span>{isBn ? 'প্রোফাইল ও অনুমতি' : 'My Profile & Access'}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('company-info')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'company-info'
                ? 'border-[#00D4FF] text-[#00D4FF] bg-[#0B1224]'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{isBn ? 'কোম্পানি Top Bar তথ্য' : 'Company Top Bar Info'}</span>
            {!isAdmin && <Lock className="w-3 h-3 text-slate-500" />}
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('role-access')}
              className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                tab === 'role-access'
                  ? 'border-[#00D4FF] text-[#00D4FF] bg-[#0B1224]'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{isBn ? 'Admin / Staff / Share Partner' : 'Team & Share Partner Roles'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTab('switch-account')}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'switch-account'
                ? 'border-[#00D4FF] text-[#00D4FF] bg-[#0B1224]'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{isBn ? 'প্রোফাইল পরিবর্তন / লগইন' : 'Switch / Sign In'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* TAB 1: MY PROFILE & PERMISSIONS */}
          {tab === 'my-profile' && (
            <div className="space-y-5">
              {!isAdmin && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-4 py-3 flex items-start gap-3 text-xs text-amber-200">
                  <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      {isBn
                        ? 'Read-Only ও Search মোড সক্রিয় (Edit / Delete বন্ধ)'
                        : 'Read-Only & Search Mode Active (Edit / Delete Locked)'}
                    </div>
                    <p className="text-amber-200/80 mt-0.5">
                      {isBn
                        ? 'Admin কর্তৃক নির্ধারিত পোর্টালগুলোতে আপনি সার্চ করে গ্রাহক, ONU, ফাইবার লস, SFP এবং অভিযোগের বিস্তারিত দেখে সমস্যা সমাধান করতে পারবেন। কোনো পোর্টালের তথ্য Edit বা ডিলিট করতে পারবেন না।'
                        : 'You can search and inspect full details across Admin-permitted portals to diagnose and resolve issues, but editing or deleting portal information is disabled.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <form
                  onSubmit={handleSaveSelfProfile}
                  className="rounded-2xl bg-[#080D1A] border border-slate-800 p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">
                      {isBn ? 'প্রোফাইল পরিচিতি' : 'Profile Identity'}
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400">
                      @{activeProfile.username}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-full ring-2 ring-[#00D4FF] bg-slate-800 overflow-hidden flex items-center justify-center text-base font-bold text-cyan-300 shrink-0">
                      {myAvatar ? (
                        <img
                          src={myAvatar}
                          alt={myName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{avatarInitials || 'U'}</span>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="space-y-1.5">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 cursor-pointer">
                          <Camera className="w-3.5 h-3.5" />
                          <span>{uploadingAvatar ? 'আপলোড হচ্ছে...' : 'ছবি পরিবর্তন করুন'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleUploadAvatarFile(e, 'self')}
                          />
                        </label>
                        {myAvatar && (
                          <button
                            type="button"
                            onClick={() => setMyAvatar('')}
                            className="block text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            ছবি সরান
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1">নাম (Full Name)</label>
                      <input
                        type="text"
                        value={myName}
                        disabled={!isAdmin}
                        onChange={(e) => setMyName(e.target.value)}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">পদবি (Role Label)</label>
                      <input
                        type="text"
                        value={activeProfile.designationBn}
                        disabled
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-slate-300 opacity-75"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">মোবাইল নম্বর</label>
                      <input
                        type="text"
                        value={myPhone}
                        disabled={!isAdmin}
                        onChange={(e) => setMyPhone(e.target.value)}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white font-mono disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Gmail / Email</label>
                      <input
                        type="email"
                        value={myGmail}
                        disabled={!isAdmin}
                        onChange={(e) => setMyGmail(e.target.value)}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white disabled:opacity-65"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-slate-400 mb-1">দায়িত্বশীল এলাকা (Area / Zone)</label>
                      <input
                        type="text"
                        value={myArea}
                        disabled={!isAdmin}
                        onChange={(e) => setMyArea(e.target.value)}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white disabled:opacity-65"
                      />
                    </div>
                    {typeof activeProfile.sharePercent === 'number' && (
                      <div className="sm:col-span-2 rounded-xl bg-violet-500/10 border border-violet-400/30 px-3 py-2 flex items-center justify-between">
                        <span className="text-violet-200 font-medium">শেয়ার পার্টনার অংশীদারিত্ব</span>
                        <span className="font-mono font-bold text-violet-300">
                          {activeProfile.sharePercent}%
                        </span>
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-xl bg-[#00D4FF] hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                    >
                      প্রোফাইল সেভ করুন
                    </button>
                  )}
                </form>

                {/* Active Portal Permissions Card */}
                <div className="rounded-2xl bg-[#080D1A] border border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">
                      {isBn ? 'অনুমোদিত পোর্টাল ও কাজের সীমা' : 'Permitted Portals & Work Scope'}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        isAdmin
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {isAdmin ? 'Admin Full Access' : 'Search & View Only'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {PORTAL_PERMISSION_META.map((perm) => {
                      const enabled = isAdmin || Boolean(activeProfile.allowedPortals?.[perm.key]);
                      return (
                        <div
                          key={perm.key}
                          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                            enabled
                              ? 'bg-emerald-500/8 border-emerald-500/30 text-slate-100'
                              : 'bg-[#0F172A] border-slate-800 text-slate-400'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold flex items-center gap-1.5">
                              {enabled ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              )}
                              <span>{isBn ? perm.labelBn : perm.labelEn}</span>
                            </div>
                            <div className="text-[11px] opacity-75 truncate">{perm.descBn}</div>
                          </div>
                          <span className="text-[10px] font-mono shrink-0">
                            {enabled ? (isAdmin ? 'EDIT+VIEW' : 'SEARCH+VIEW') : 'LOCKED'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-xl bg-[#0F172A] border border-slate-800 px-3 py-2 text-[11px] text-slate-300 flex items-center justify-between">
                    <span>পোর্টাল তথ্য Edit / Delete ক্ষমতা</span>
                    <span
                      className={`font-mono font-bold ${
                        isAdmin ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {isAdmin ? 'ENABLED (ADMIN)' : 'DISABLED (READ-ONLY)'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: COMPANY TOP BAR SETTINGS */}
          {tab === 'company-info' && (
            <form onSubmit={handleSaveCompany} className="space-y-4">
              {!isAdmin && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    কোম্পানির নাম, পরিচালক, লোগো, ঠিকানা, মোবাইল ও Gmail শুধুমাত্র Admin পরিবর্তন করতে পারবেন।
                  </span>
                </div>
              )}

              {/* Live Top Bar Preview */}
              <div className="rounded-xl bg-[#060A14] border border-cyan-500/30 p-3 space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                  Live Top Bar Preview (সব পেইজে প্রদর্শিত হবে)
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#080D1A] border border-slate-800 px-3 py-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0F172A] border border-cyan-400/40 overflow-hidden flex items-center justify-center shrink-0">
                      {companyDraft.logoDataUrl ? (
                        <img
                          src={companyDraft.logoDataUrl}
                          alt={companyDraft.companyName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Building2 className="w-5 h-5 text-cyan-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">
                        {companyDraft.companyName || 'Company Name'}
                      </div>
                      <div className="text-[11px] text-cyan-300 truncate">
                        পরিচালক: {companyDraft.directorName || 'Director Name'}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-emerald-400" />
                      {companyDraft.address}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Phone className="w-3 h-3 text-sky-400" />
                      {companyDraft.mobile}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3 h-3 text-amber-400" />
                      {companyDraft.gmail}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Company Name (কোম্পানির নাম)</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={companyDraft.companyName}
                    onChange={(e) =>
                      setCompanyDraft((p) => ({ ...p, companyName: e.target.value }))
                    }
                    className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white disabled:opacity-65"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">পরিচালক এর নাম (Director Name)</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={companyDraft.directorName}
                    onChange={(e) =>
                      setCompanyDraft((p) => ({ ...p, directorName: e.target.value }))
                    }
                    className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white disabled:opacity-65"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Company Mobile Number</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={companyDraft.mobile}
                    onChange={(e) => setCompanyDraft((p) => ({ ...p, mobile: e.target.value }))}
                    className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white font-mono disabled:opacity-65"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Company Gmail</label>
                  <input
                    type="email"
                    required
                    disabled={!isAdmin}
                    value={companyDraft.gmail}
                    onChange={(e) => setCompanyDraft((p) => ({ ...p, gmail: e.target.value }))}
                    className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white disabled:opacity-65"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-slate-400 mb-1">Company Address (কোম্পানির ঠিকানা)</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={companyDraft.address}
                    onChange={(e) => setCompanyDraft((p) => ({ ...p, address: e.target.value }))}
                    className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white disabled:opacity-65"
                  />
                </div>

                {/* Company Logo Upload / URL */}
                <div className="sm:col-span-2 rounded-xl bg-[#080D1A] border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-[#0F172A] border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                      {companyDraft.logoDataUrl ? (
                        <img
                          src={companyDraft.logoDataUrl}
                          alt="Company Logo"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Building2 className="w-6 h-6 text-cyan-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-white">Company Logo</div>
                      <div className="text-[11px] text-slate-400">
                        PNG, JPG বা WebP লোগো আপলোড করুন (Top Bar-এ সব সময় দেখাবে)
                      </div>
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      <label className="px-3 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{uploadingLogo ? 'আপলোড হচ্ছে...' : 'লোগো আপলোড'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handleUploadLogoFile}
                        />
                      </label>
                      {companyDraft.logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setCompanyDraft((p) => ({ ...p, logoDataUrl: '' }))}
                          className="px-2.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs cursor-pointer"
                        >
                          মুছুন
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {isAdmin && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-[#00D4FF] hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
                  >
                    কোম্পানি তথ্য Top Bar-এ সেভ করুন
                  </button>
                </div>
              )}
            </form>
          )}

          {/* TAB 3: ADMIN TEAM & SHARE PARTNER ROLE SETTINGS */}
          {tab === 'role-access' && isAdmin && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {(
                    [
                      { id: 'all', label: 'সকল প্রোফাইল' },
                      { id: 'admin', label: 'Admin' },
                      { id: 'staff', label: 'Staff' },
                      { id: 'share_partner', label: 'Share Partner' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRoleFilter(item.id)}
                      className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                        roleFilter === item.id
                          ? 'bg-[#00D4FF] text-slate-950'
                          : 'bg-[#0F172A] text-slate-300 hover:bg-slate-800 border border-slate-700/80'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => openCreateMember('staff')}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Staff প্রোফাইল</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateMember('share_partner')}
                    className="px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Share Partner</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateMember('admin')}
                    className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Admin</span>
                  </button>
                </div>
              </div>

              {/* Create / Edit Member Drawer */}
              {memberFormOpen && (
                <form
                  onSubmit={handleSaveMember}
                  className="rounded-2xl bg-[#080D1A] border border-cyan-500/40 p-4 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <h4 className="text-sm font-bold text-white">
                      {editingMemberId
                        ? `প্রোফাইল এডিট: ${memberDraft.fullName}`
                        : `নতুন ${memberDraft.designationBn} প্রোফাইল তৈরি`}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setMemberFormOpen(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1">Role (ধরন)</label>
                      <select
                        value={memberDraft.role}
                        onChange={(e) => {
                          const r = e.target.value as TeamRoleType;
                          setMemberDraft((prev) => ({
                            ...prev,
                            role: r,
                            designationBn: getRoleDefaultDesignationBn(r),
                            canEditPortals: r === 'admin',
                            allowedPortals:
                              r === 'admin' ? { ...ALL_PORTALS_ENABLED } : prev.allowedPortals,
                          }));
                        }}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      >
                        <option value="admin">Admin (পরিচালক / এডমিন)</option>
                        <option value="staff">Staff (স্টাফ)</option>
                        <option value="share_partner">Share Partner (শেয়ার পার্টনার)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Full Name (নাম)</label>
                      <input
                        type="text"
                        required
                        value={memberDraft.fullName}
                        onChange={(e) =>
                          setMemberDraft((p) => ({ ...p, fullName: e.target.value }))
                        }
                        placeholder="যেমন: Md. Hasan / Partner Name"
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Username (লগইন আইডি)</label>
                      <input
                        type="text"
                        required
                        value={memberDraft.username}
                        onChange={(e) =>
                          setMemberDraft((p) => ({ ...p, username: e.target.value.toLowerCase() }))
                        }
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">বাংলা পদবি শিরোনাম</label>
                      <input
                        type="text"
                        value={memberDraft.designationBn}
                        onChange={(e) =>
                          setMemberDraft((p) => ({ ...p, designationBn: e.target.value }))
                        }
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">মোবাইল</label>
                      <input
                        type="text"
                        value={memberDraft.phone}
                        onChange={(e) => setMemberDraft((p) => ({ ...p, phone: e.target.value }))}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Gmail / Email</label>
                      <input
                        type="email"
                        value={memberDraft.gmail}
                        onChange={(e) => setMemberDraft((p) => ({ ...p, gmail: e.target.value }))}
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">এলাকা / জোন</label>
                      <input
                        type="text"
                        value={memberDraft.areaZone}
                        onChange={(e) =>
                          setMemberDraft((p) => ({ ...p, areaZone: e.target.value }))
                        }
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">
                        লগইন পাসওয়ার্ড (ঐচ্ছিক / রিসেট)
                      </label>
                      <input
                        type="password"
                        value={memberPassword}
                        onChange={(e) => setMemberPassword(e.target.value)}
                        placeholder="কমপক্ষে ৪ অক্ষর"
                        className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white"
                      />
                    </div>
                    {memberDraft.role === 'share_partner' && (
                      <div>
                        <label className="block text-slate-400 mb-1">শেয়ার অংশীদারিত্ব (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={memberDraft.sharePercent ?? 20}
                          onChange={(e) =>
                            setMemberDraft((p) => ({
                              ...p,
                              sharePercent: Number(e.target.value || 0),
                            }))
                          }
                          className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2 text-white font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {/* Avatar upload inside form */}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="w-11 h-11 rounded-full ring-2 ring-[#00D4FF] bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                      {memberDraft.avatarDataUrl ? (
                        <img
                          src={memberDraft.avatarDataUrl}
                          alt={memberDraft.fullName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Users className="w-5 h-5 text-cyan-300" />
                      )}
                    </div>
                    <label className="px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-cyan-300 font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>প্রোফাইল ছবি আপলোড</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadAvatarFile(e, 'member-form')}
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 ml-auto text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={memberDraft.active}
                        onChange={(e) =>
                          setMemberDraft((p) => ({ ...p, active: e.target.checked }))
                        }
                        className="accent-cyan-400"
                      />
                      <span>প্রোফাইল সক্রিয় (Active)</span>
                    </label>
                  </div>

                  {/* Portal Visibility Checkboxes (Admin Determines) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-cyan-300">
                        Admin নির্ধারিত পোর্টাল ও কাজ দেখার অনুমতি (Search & View)
                      </span>
                      {memberDraft.role !== 'admin' && (
                        <span className="text-[11px] font-semibold text-rose-300">
                          Edit / Delete সম্পূর্ণ নিষিদ্ধ (Read-Only)
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                      {PORTAL_PERMISSION_META.map((perm) => {
                        const checked =
                          memberDraft.role === 'admin' ||
                          Boolean(memberDraft.allowedPortals?.[perm.key]);
                        return (
                          <label
                            key={perm.key}
                            className={`rounded-xl border p-2.5 flex items-start gap-2 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-cyan-500/10 border-cyan-400/40 text-white'
                                : 'bg-[#0F172A] border-slate-800 text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={memberDraft.role === 'admin'}
                              checked={checked}
                              onChange={(e) =>
                                setMemberDraft((p) => ({
                                  ...p,
                                  allowedPortals: {
                                    ...p.allowedPortals,
                                    [perm.key]: e.target.checked,
                                  } as Record<PortalPermissionKey, boolean>,
                                }))
                              }
                              className="mt-0.5 accent-cyan-400"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold">{perm.labelBn}</div>
                              <div className="text-[10px] opacity-75">{perm.descBn}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {memberDraft.role !== 'admin' && (
                      <label className="rounded-xl border border-slate-800 bg-[#0F172A] p-2.5 flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={memberDraft.canViewFinancials}
                          onChange={(e) =>
                            setMemberDraft((p) => ({
                              ...p,
                              canViewFinancials: e.target.checked,
                            }))
                          }
                          className="accent-cyan-400"
                        />
                        <span>
                          বিলিং কালেকশন ও বকেয়া আর্থিক সারাংশ দেখতে পারবেন (শুধুমাত্র দেখা ও সার্চ — কোনো Edit/Delete নয়)
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setMemberFormOpen(false)}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="submit"
                      disabled={savingMember}
                      className="px-5 py-2 rounded-xl bg-[#00D4FF] hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
                    >
                      {savingMember ? 'সেভ হচ্ছে...' : 'প্রোফাইল ও অনুমতি সংরক্ষণ করুন'}
                    </button>
                  </div>
                </form>
              )}

              {/* Existing Profiles List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredProfiles.map((member) => {
                  const isCurrent = member.id === activeProfile.id;
                  const permittedLabels = PORTAL_PERMISSION_META.filter(
                    (pm) => member.role === 'admin' || member.allowedPortals?.[pm.key]
                  ).map((pm) => pm.labelEn);
                  return (
                    <div
                      key={member.id}
                      className={`rounded-2xl border p-3.5 space-y-2.5 ${
                        isCurrent
                          ? 'bg-[#0B162E] border-[#00D4FF]/60'
                          : 'bg-[#080D1A] border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-full ring-2 ring-[#00D4FF] bg-slate-800 overflow-hidden flex items-center justify-center text-xs font-bold text-cyan-300 shrink-0">
                            {member.avatarDataUrl ? (
                              <img
                                src={member.avatarDataUrl}
                                alt={member.fullName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>{member.fullName.slice(0, 2).toUpperCase()}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                              <span>{member.fullName}</span>
                              {!member.active && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-cyan-300 truncate">
                              {member.designationBn} · @{member.username}
                              {typeof member.sharePercent === 'number'
                                ? ` · ${member.sharePercent}% Share`
                                : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditMember(member)}
                            className="px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-300 cursor-pointer"
                          >
                            Edit
                          </button>
                          {member.id !== 'profile-admin-primary' && !isCurrent && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMember(member)}
                              className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                              title="Delete profile"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
                        {member.phone && <span className="font-mono">{member.phone}</span>}
                        {member.gmail && <span>{member.gmail}</span>}
                        {member.areaZone && <span>Zone: {member.areaZone}</span>}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold ${
                            member.role === 'admin'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {member.role === 'admin'
                            ? 'Full Admin Control'
                            : 'Search & View Only · No Edit/Delete'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#0F172A] border border-slate-800 text-slate-300">
                          {permittedLabels.length} Portals
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                        <span className="text-[10.5px] text-slate-400 truncate">
                          {permittedLabels.join(', ') || 'No portals assigned'}
                        </span>
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => {
                              onSwitchActiveProfile(member, { viaAdminPreview: true });
                              onNotify(`${member.fullName} ভিউ মোডে প্রবেশ করেছেন।`);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-semibold shrink-0 cursor-pointer"
                          >
                            প্রিভিউ / সুইচ
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: PROFILE SWITCH OR CREDENTIAL SIGN-IN */}
          {tab === 'switch-account' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <form
                onSubmit={handleCredentialSwitchLogin}
                className="rounded-2xl bg-[#080D1A] border border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <KeyRound className="w-4 h-4 text-[#00D4FF]" />
                  <span>Username ও Password দিয়ে লগইন করুন</span>
                </div>
                <p className="text-xs text-slate-400">
                  Admin, Staff অথবা Share Partner হিসেবে নিজস্ব ইউজারনেম ও পাসওয়ার্ড দিয়ে প্রবেশ করুন।
                </p>

                {loginError && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Username</label>
                    <input
                      type="text"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      placeholder="admin / staff01 / partner01"
                      className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Password</label>
                    <input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl bg-[#0F172A] border border-slate-700/80 px-3 py-2.5 text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loggingIn}
                  className="w-full py-2.5 rounded-xl bg-[#00D4FF] hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
                >
                  {loggingIn ? 'যাচাই করা হচ্ছে...' : 'সাইন-ইন করুন'}
                </button>
              </form>

              <div className="rounded-2xl bg-[#080D1A] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Search className="w-4 h-4 text-[#00D4FF]" />
                  <span>দ্রুত রোল প্রিভিউ / তালিকা</span>
                </div>
                <p className="text-xs text-slate-400">
                  {isAdmin
                    ? 'Admin হিসেবে নিচের যেকোনো Staff বা Share Partner প্রোফাইলে ক্লিক করে তাদের Search & View অভিজ্ঞতা পরীক্ষা করতে পারবেন।'
                    : 'আপনি বর্তমানে সীমিত Read-Only মোডে আছেন। Admin মোডে ফিরতে বাম পাশের ফর্মে Admin পাসওয়ার্ড দিয়ে সাইন-ইন করুন।'}
                </p>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {teamProfiles
                    .filter((p) => p.active)
                    .map((member) => {
                      const isCurrent = member.id === activeProfile.id;
                      const canInstantSwitch = isAdmin || member.role !== 'admin';
                      return (
                        <button
                          key={member.id}
                          type="button"
                          disabled={!isAdmin && member.role === 'admin'}
                          onClick={() => {
                            if (!canInstantSwitch) return;
                            onSwitchActiveProfile(member, { viaAdminPreview: isAdmin });
                            onNotify(
                              `${member.fullName} (${member.designationBn}) মোড সক্রিয় হয়েছে।`
                            );
                            onClose();
                          }}
                          className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors ${
                            isCurrent
                              ? 'bg-cyan-500/15 border-[#00D4FF] text-white'
                              : canInstantSwitch
                              ? 'bg-[#0F172A] hover:bg-slate-800 border-slate-800 text-slate-200 cursor-pointer'
                              : 'bg-[#0F172A]/40 border-slate-800/60 text-slate-500 opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{member.fullName}</div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {member.designationBn} · @{member.username}
                              </div>
                            </div>
                          </div>
                          {isCurrent ? (
                            <Check className="w-4 h-4 text-[#00D4FF] shrink-0" />
                          ) : member.role === 'admin' && !isAdmin ? (
                            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          ) : (
                            <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                              Switch
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
