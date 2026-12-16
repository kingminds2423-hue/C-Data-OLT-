import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Store,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FieldStaffRole, NavTab, TeamMemberProfile, UserAccountProfile } from '../types/olt';
import { triggerOpenPlayStoreModal } from '../utils/appStoreLinks';
import { ERP_NAV_ITEMS, getErpNavLabel } from '../utils/navItems';
import { canProfileAccessTab } from '../utils/orgProfileStore';
import {
  AppSessionRole,
  AppSessionState,
  clearCustomOltCredentials,
  getStoredOltAuth,
  loginRegisteredUserAccount,
  registerUserAccount,
  resetRegisteredUserPassword,
  setCustomOltCredentials,
  verifyOltAppCredentials,
} from '../utils/oltAuth';

export type AuthSidebarPanel = 'login' | 'forgot' | 'register' | 'staff';

interface ErpSidebarProps {
  lang: 'en' | 'bn';
  hostname: string;
  mgmtIp: string;
  oltPortalUrl: string;
  authSession: AppSessionState;
  activeTab: NavTab;
  showErpHub: boolean;
  onOpenErpHub: () => void;
  onSelectTab: (tab: NavTab) => void;
  bandwidthAlertCount?: number;
  pendingFieldTaskCount?: number;
  pendingAuthorizationCount?: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  requestedPanel?: AuthSidebarPanel | null;
  onClearRequestedPanel?: () => void;
  onLoginSuccess: (
    operatorName: string,
    rememberDevice: boolean,
    options?: {
      role?: AppSessionRole;
      staffId?: string;
      staffPhone?: string;
      targetTab?: NavTab;
      profile?: Partial<UserAccountProfile>;
    }
  ) => void;
  onLockApp: () => void;
  onOpenMyDashboard: () => void;
  activeProfile?: TeamMemberProfile;
  onOpenProfileSettings?: () => void;
}

const SIDEBAR_NAV_GROUPS: {
  id: string;
  titleEn: string;
  titleBn: string;
  tabs: NavTab[];
}[] = [
  {
    id: 'operations',
    titleEn: 'Core Operations',
    titleBn: 'মূল অপারেশন',
    tabs: ['overview', 'onu', 'customers', 'power-loss-portal', 'bandwidth', 'sfp-telemetry', 'field-staff'],
  },
  {
    id: 'infrastructure',
    titleEn: 'Fiber & Mapping',
    titleBn: 'ফাইবার ও টুলস',
    tabs: ['deployment', 'cable-auditor', 'mac-matching', 'home-systems', 'ai-intelligence'],
  },
  {
    id: 'system',
    titleEn: 'System & Reports',
    titleBn: 'সিস্টেম ও রিপোর্ট',
    tabs: ['statistics', 'configuration', 'maintenance', 'live-olt', 'my-dashboard'],
  },
];

export const ErpSidebar: React.FC<ErpSidebarProps> = React.memo(({
  lang,
  hostname,
  mgmtIp,
  oltPortalUrl,
  authSession,
  activeTab,
  showErpHub,
  onOpenErpHub,
  onSelectTab,
  bandwidthAlertCount = 0,
  pendingFieldTaskCount = 0,
  pendingAuthorizationCount = 0,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  requestedPanel,
  onClearRequestedPanel,
  onLoginSuccess,
  onLockApp,
  onOpenMyDashboard,
  activeProfile,
  onOpenProfileSettings,
}) => {
  const initialJoinCode = (() => {
    try {
      const code = new URLSearchParams(window.location.search).get('join');
      return code && code.trim() ? code.trim().toUpperCase() : '';
    } catch {
      return '';
    }
  })();

  const [panel, setPanel] = useState<AuthSidebarPanel>(() =>
    initialJoinCode ? 'staff' : 'login'
  );
  const [customAuth, setCustomAuth] = useState(() => getStoredOltAuth());

  // Login state
  const [username, setUsername] = useState(() => getStoredOltAuth()?.username || 'admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [verifyLiveOlt, setVerifyLiveOlt] = useState(false);

  // Forgot Password state (both Registered Account & Admin OLT reset)
  const [forgotTarget, setForgotTarget] = useState<'account' | 'admin'>('account');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetVerifyContact, setResetVerifyContact] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [adminVerifyHost, setAdminVerifyHost] = useState('');
  const [newAdminUser, setNewAdminUser] = useState(() => getStoredOltAuth()?.username || 'admin');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');

  // Create Account state
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regRole, setRegRole] = useState('Operator');
  const [regAreaZone, setRegAreaZone] = useState('Bhola Sadar');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Field Staff Join state
  const [staffInviteCode, setStaffInviteCode] = useState(initialJoinCode);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<FieldStaffRole>('Technician');
  const [staffZone, setStaffZone] = useState('Bhola Sadar');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showSignedInForgot, setShowSignedInForgot] = useState(false);
  const [authPanelOpen, setAuthPanelOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');

  useEffect(() => {
    if (requestedPanel) {
      setPanel(requestedPanel);
      setAuthPanelOpen(true);
      if (requestedPanel === 'forgot' && authSession.unlocked) {
        setShowSignedInForgot(true);
      }
      setErrorMsg(null);
      onClearRequestedPanel?.();
    }
  }, [requestedPanel, authSession.unlocked, onClearRequestedPanel]);

  const switchPanel = (next: AuthSidebarPanel) => {
    setPanel(next);
    setAuthPanelOpen(true);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!username.trim() || !password) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে Username এবং Password দিন।'
          : 'Please enter both Username and Password.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (verifyLiveOlt) {
        const resp = await fetch('/api/olt/login-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: oltPortalUrl,
            username: username.trim(),
            password,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (data.ok) {
          setPassword('');
          onLoginSuccess(username.trim(), rememberDevice);
          return;
        }
        setErrorMsg(
          data.error ||
            (lang === 'bn'
              ? 'লাইভ OLT যাচাই সফল হয়নি। Local পাসওয়ার্ড দিয়ে চেষ্টা করুন।'
              : 'Live OLT login failed. Try Local Password login.')
        );
        return;
      }

      const registeredRes = await loginRegisteredUserAccount(username, password);
      if (registeredRes.ok && registeredRes.user) {
        setPassword('');
        onLoginSuccess(registeredRes.user.username, rememberDevice, {
          role: 'member',
          profile: registeredRes.user,
          staffPhone: registeredRes.user.phone || undefined,
        });
        return;
      }

      const localRes = await verifyOltAppCredentials(username, password);
      if (localRes.valid) {
        setPassword('');
        onLoginSuccess(localRes.normalizedUser, rememberDevice);
        return;
      }

      setErrorMsg(
        lang === 'bn'
          ? 'Username বা Password সঠিক নয়। পাসওয়ার্ড ভুলে গেলে Forgot Password ব্যবহার করুন।'
          : 'Invalid Username or Password. Use Forgot Password if needed.'
      );
    } catch {
      setErrorMsg(
        lang === 'bn' ? 'লগইন যাচাই করতে সমস্যা হয়েছে।' : 'Failed to verify credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccountPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!resetIdentifier.trim() || !resetVerifyContact.trim() || !resetNewPassword) {
      setErrorMsg(
        lang === 'bn'
          ? 'Username/Email, যাচাই তথ্য (ফোন/ইমেইল) এবং নতুন পাসওয়ার্ড দিন।'
          : 'Enter Username/Email, registered Phone/Email, and new password.'
      );
      return;
    }
    if (resetNewPassword.length < 6) {
      setErrorMsg(
        lang === 'bn'
          ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'New password must be at least 6 characters.'
      );
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMsg(
        lang === 'bn' ? 'দুইবারের পাসওয়ার্ড মিলেনি।' : 'Passwords do not match.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetRegisteredUserPassword({
        identifier: resetIdentifier.trim(),
        verifyContact: resetVerifyContact.trim(),
        newPassword: resetNewPassword,
      });
      if (!res.ok) {
        setErrorMsg(
          res.error ||
            (lang === 'bn' ? 'পাসওয়ার্ড রিসেট করা যায়নি।' : 'Password reset failed.')
        );
        return;
      }
      setUsername(res.username || resetIdentifier.trim());
      setResetNewPassword('');
      setResetConfirmPassword('');
      setPassword('');
      setSuccessMsg(
        lang === 'bn'
          ? `পাসওয়ার্ড রিসেট সফল হয়েছে (${res.username})! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।`
          : `Password reset complete for ${res.username}. Sign in with your new password.`
      );
      setPanel('login');
      setShowSignedInForgot(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const verify = adminVerifyHost.trim().toLowerCase();
    const matchesHost =
      verify === mgmtIp.trim().toLowerCase() ||
      verify === hostname.trim().toLowerCase() ||
      verify === 'admin';
    if (!matchesHost) {
      setErrorMsg(
        lang === 'bn'
          ? `সঠিক OLT IP (${mgmtIp}) বা Hostname (${hostname}) দিয়ে যাচাই করুন।`
          : `Verify using OLT IP (${mgmtIp}) or Hostname (${hostname}).`
      );
      return;
    }
    if (newAdminPass.length < 4) {
      setErrorMsg(
        lang === 'bn'
          ? 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।'
          : 'Admin password must be at least 4 characters.'
      );
      return;
    }
    if (newAdminPass !== confirmAdminPass) {
      setErrorMsg(
        lang === 'bn' ? 'দুইবারের পাসওয়ার্ড মিলেনি।' : 'Passwords do not match.'
      );
      return;
    }

    const saved = await setCustomOltCredentials(newAdminUser, newAdminPass);
    setCustomAuth(saved);
    setUsername(saved.username);
    setPassword('');
    setNewAdminPass('');
    setConfirmAdminPass('');
    setAdminVerifyHost('');
    setSuccessMsg(
      lang === 'bn'
        ? `অ্যাডমিন পাসওয়ার্ড রিসেট হয়েছে (${saved.username})। এখন লগইন করতে পারেন।`
        : `Admin credentials updated (${saved.username}). Ready to sign in.`
    );
    setPanel('login');
    setShowSignedInForgot(false);
  };

  const handleResetToDefaultAdmin = () => {
    clearCustomOltCredentials();
    setCustomAuth(null);
    setUsername('admin');
    setPassword('');
    setErrorMsg(null);
    setSuccessMsg(
      lang === 'bn'
        ? 'ডিফল্ট অ্যাডমিন পাসওয়ার্ড (admin / admin) রিস্টোর হয়েছে।'
        : 'Default admin credentials (admin / admin) restored.'
    );
    setPanel('login');
    setShowSignedInForgot(false);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!regFullName.trim() || !regUsername.trim() || !regPassword) {
      setErrorMsg(
        lang === 'bn'
          ? 'পুরো নাম, ইউজারনেম এবং পাসওয়ার্ড দিন।'
          : 'Enter Full Name, Username, and Password.'
      );
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg(
        lang === 'bn'
          ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'Password must be at least 6 characters.'
      );
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg(
        lang === 'bn' ? 'দুইবারের পাসওয়ার্ড মিলেনি।' : 'Passwords do not match.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerUserAccount({
        fullName: regFullName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        role: regRole,
        areaZone: regAreaZone.trim() || 'Bhola Sadar',
        password: regPassword,
      });
      if (!res.ok || !res.user) {
        setErrorMsg(
          res.error ||
            (lang === 'bn' ? 'রেজিস্ট্রেশন সম্পন্ন হয়নি।' : 'Registration failed.')
        );
        return;
      }
      setRegPassword('');
      setRegConfirmPassword('');
      onLoginSuccess(res.user.username, rememberDevice, {
        role: 'member',
        profile: res.user,
        staffPhone: res.user.phone || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFieldStaffJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!staffInviteCode.trim() || !staffName.trim() || !staffPhone.trim()) {
      setErrorMsg(
        lang === 'bn'
          ? 'টিম কোড, নাম এবং মোবাইল নম্বর লিখুন।'
          : 'Enter Team Invite Code, Full Name, and Mobile Number.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/field/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteCode: staffInviteCode.trim().toUpperCase(),
          name: staffName.trim(),
          phone: staffPhone.trim(),
          role: staffRole,
          areaZone: staffZone.trim() || 'Bhola Sadar',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        staffMember?: { id: string; name: string; phone: string };
      };
      if (!data.ok || !data.staffMember) {
        setErrorMsg(
          data.error ||
            (lang === 'bn'
              ? 'টিম কোড সঠিক নয় বা জয়েন করতে ব্যর্থ হয়েছে।'
              : 'Invalid invite code or unable to join.')
        );
        return;
      }
      onLoginSuccess(data.staffMember.name, rememberDevice, {
        role: 'staff',
        staffId: data.staffMember.id,
        staffPhone: data.staffMember.phone,
        targetTab: 'field-staff',
      });
    } catch {
      setErrorMsg(
        lang === 'bn'
          ? 'সার্ভারের সাথে সংযোগ করা যায়নি।'
          : 'Unable to reach server for field join.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderForgotPasswordForm = () => (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0F172A] border border-slate-700/80 p-1 text-[11px]">
        <button
          type="button"
          onClick={() => {
            setForgotTarget('account');
            setErrorMsg(null);
          }}
          className={`py-1.5 px-2 rounded-md font-semibold cursor-pointer transition-colors ${
            forgotTarget === 'account'
              ? 'bg-cyan-600 text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {lang === 'bn' ? 'ইউজার অ্যাকাউন্ট' : 'User Account'}
        </button>
        <button
          type="button"
          onClick={() => {
            setForgotTarget('admin');
            setErrorMsg(null);
          }}
          className={`py-1.5 px-2 rounded-md font-semibold cursor-pointer transition-colors ${
            forgotTarget === 'admin'
              ? 'bg-violet-600 text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {lang === 'bn' ? 'অ্যাডমিন OLT' : 'Admin OLT'}
        </button>
      </div>

      {forgotTarget === 'account' ? (
        <form onSubmit={handleAccountPasswordReset} className="space-y-2.5 text-xs">
          <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/25 px-2.5 py-2 text-[11px] text-cyan-200 leading-relaxed">
            {lang === 'bn'
              ? 'নিবন্ধিত Username বা Email এবং প্রোফাইলের Phone/Email দিয়ে যাচাই করে নতুন পাসওয়ার্ড সেট করুন।'
              : 'Verify with your registered Username/Email and Phone or Email to reset your password.'}
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'ইউজারনেম বা ইমেইল *' : 'Username or Email *'}
            </label>
            <input
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              value={resetIdentifier}
              onChange={(e) => setResetIdentifier(e.target.value)}
              placeholder="karim.isp / user@isp.net"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn'
                ? 'যাচাই (নিবন্ধিত ফোন বা ইমেইল) *'
                : 'Verify (Registered Phone or Email) *'}
            </label>
            <input
              type="text"
              required
              value={resetVerifyContact}
              onChange={(e) => setResetVerifyContact(e.target.value)}
              placeholder="017XXXXXXXX"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'নতুন পাসওয়ার্ড (৬+ অক্ষর) *' : 'New Password (6+ chars) *'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={resetNewPassword}
              onChange={(e) => setResetNewPassword(e.target.value)}
              placeholder="••••••"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'নিশ্চিত নতুন পাসওয়ার্ড *' : 'Confirm New Password *'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={resetConfirmPassword}
              onChange={(e) => setResetConfirmPassword(e.target.value)}
              placeholder="••••••"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              {submitting
                ? lang === 'bn'
                  ? 'রিসেট হচ্ছে...'
                  : 'Resetting...'
                : lang === 'bn'
                ? 'পাসওয়ার্ড রিসেট করুন'
                : 'Reset Account Password'}
            </span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleAdminPasswordReset} className="space-y-2.5 text-xs">
          <div className="rounded-lg bg-violet-500/10 border border-violet-500/30 px-2.5 py-2 text-[11px] text-violet-200 leading-relaxed">
            {lang === 'bn'
              ? `নতুন অ্যাডমিন পাসওয়ার্ড সেট করতে OLT IP (${mgmtIp}) বা Hostname (${hostname}) লিখুন।`
              : `Enter OLT IP (${mgmtIp}) or Hostname (${hostname}) to set a new local admin password.`}
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'OLT IP বা Hostname যাচাই *' : 'Verify OLT IP or Hostname *'}
            </label>
            <input
              type="text"
              required
              value={adminVerifyHost}
              onChange={(e) => setAdminVerifyHost(e.target.value)}
              placeholder={mgmtIp}
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'অ্যাডমিন Username' : 'Admin Username'}
            </label>
            <input
              type="text"
              required
              value={newAdminUser}
              onChange={(e) => setNewAdminUser(e.target.value)}
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-violet-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'নতুন পাসওয়ার্ড (৪+ অক্ষর) *' : 'New Password (4+ chars) *'}
            </label>
            <input
              type="password"
              required
              minLength={4}
              value={newAdminPass}
              onChange={(e) => setNewAdminPass(e.target.value)}
              placeholder="••••"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              {lang === 'bn' ? 'নিশ্চিত পাসওয়ার্ড *' : 'Confirm Password *'}
            </label>
            <input
              type="password"
              required
              minLength={4}
              value={confirmAdminPass}
              onChange={(e) => setConfirmAdminPass(e.target.value)}
              placeholder="••••"
              className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer flex items-center justify-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {lang === 'bn' ? 'নতুন অ্যাডমিন পাসওয়ার্ড সেট করুন' : 'Save Admin Password'}
            </span>
          </button>

          {customAuth && (
            <button
              type="button"
              onClick={handleResetToDefaultAdmin}
              className="w-full py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-[11px] font-medium text-amber-200 cursor-pointer"
            >
              {lang === 'bn'
                ? 'ডিফল্ট (admin / admin) রিস্টোর করুন'
                : 'Restore Default (admin / admin)'}
            </button>
          )}
        </form>
      )}
    </div>
  );

  const getNavBadgeCount = (tab: NavTab): number => {
    if (tab === 'field-staff') return pendingFieldTaskCount;
    if (tab === 'bandwidth') return bandwidthAlertCount;
    if (tab === 'onu') return pendingAuthorizationCount;
    return 0;
  };

  const handleNavClick = (tab: NavTab, isDrawer: boolean) => {
    setAuthPanelOpen(false);
    onSelectTab(tab);
    if (isDrawer) onCloseMobile();
  };

  const handleHomeClick = (isDrawer: boolean) => {
    setAuthPanelOpen(false);
    onOpenErpHub();
    if (isDrawer) onCloseMobile();
  };

  const renderSidebarContent = (mode: 'desktop' | 'mobile-drawer') => {
    const isRail = mode === 'desktop' && collapsed;
    const isDrawer = mode === 'mobile-drawer';

    return (
      <div className="flex flex-col h-full bg-[#080D1A] border-r border-slate-800/90 text-slate-100">
        {/* Top Brand & Collapse / Close Header */}
        <div
          className={`h-14 ${
            isRail ? 'px-1.5 justify-center' : 'px-3.5 justify-between'
          } flex items-center gap-2 border-b border-slate-800/90 shrink-0`}
        >
          {!isRail && (
            <button
              type="button"
              onClick={() => handleHomeClick(isDrawer)}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shrink-0">
                <Server className="w-4 h-4 text-sky-300" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-xs font-bold tracking-tight text-white truncate">
                  ERP OLT SYSTEM
                </div>
                <div className="text-[10.5px] font-mono text-slate-400 truncate tabular-nums">
                  {hostname} · {mgmtIp}
                </div>
              </div>
            </button>
          )}

          {isDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={lang === 'bn' ? 'মেনু বন্ধ করুন' : 'Close Navigation Menu'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={
                collapsed
                  ? lang === 'bn'
                    ? 'সাইডবার খুলুন'
                    : 'Expand Sidebar'
                  : lang === 'bn'
                  ? 'সাইডবার ছোট করুন'
                  : 'Collapse Sidebar'
              }
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Collapsed Rail Navigation + Auth Icons (Desktop only) */}
        {isRail ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            <nav
              aria-label="Collapsed sidebar navigation"
              className="flex-1 overflow-y-auto py-2.5 px-1.5 flex flex-col items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => handleHomeClick(false)}
                title={lang === 'bn' ? 'ERP হোম হাব' : 'ERP Home Hub'}
                aria-label={lang === 'bn' ? 'ERP হোম হাব' : 'ERP Home Hub'}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  showErpHub
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                    : 'border-transparent text-slate-400 hover:text-white hover:bg-[#0F172A]'
                }`}
              >
                <Home className="w-4 h-4" />
              </button>

              <div className="w-7 h-px bg-slate-800/90 my-0.5 shrink-0" />

              {ERP_NAV_ITEMS.filter((item) => canProfileAccessTab(activeProfile, item.id)).map((item) => {
                const Icon = item.icon;
                const isActive = !showErpHub && activeTab === item.id;
                const label = getErpNavLabel(item.id, lang);
                const badgeCount = getNavBadgeCount(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id, false)}
                    title={badgeCount > 0 ? `${label} (${badgeCount})` : label}
                    aria-label={label}
                    className={`relative w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      isActive
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                        : 'border-transparent text-slate-400 hover:text-white hover:bg-[#0F172A]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {badgeCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400" />
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => triggerOpenPlayStoreModal()}
                title={lang === 'bn' ? 'প্লে স্টোর অ্যাপ সেন্টার' : 'Play Store App Center'}
                aria-label={lang === 'bn' ? 'প্লে স্টোর অ্যাপ সেন্টার' : 'Play Store App Center'}
                className="w-10 h-10 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <Store className="w-4 h-4" />
              </button>
            </nav>

            {/* Bottom Account / Auth Rail Controls */}
            <div className="border-t border-slate-800/90 py-2.5 px-1.5 flex flex-col items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onToggleCollapse();
                  setAuthPanelOpen(true);
                  if (!authSession.unlocked) switchPanel('login');
                }}
                title={
                  authSession.unlocked
                    ? `${authSession.fullName || authSession.operatorName}`
                    : lang === 'bn'
                    ? 'লগইন সিস্টেম'
                    : 'Login System'
                }
                className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  authSession.unlocked
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                    : 'bg-sky-500/15 border-sky-400/45 text-sky-300 hover:text-white'
                }`}
              >
                {authSession.unlocked ? <UserCheck className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleCollapse();
                  setAuthPanelOpen(true);
                  if (authSession.unlocked) {
                    setShowSignedInForgot(true);
                  } else {
                    switchPanel('forgot');
                  }
                }}
                title={lang === 'bn' ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot Password'}
                className="w-10 h-10 rounded-xl bg-[#0F172A] border border-slate-700/80 text-amber-300 hover:border-amber-400/60 flex items-center justify-center cursor-pointer transition-colors"
              >
                <KeyRound className="w-4 h-4" />
              </button>

              {authSession.unlocked && (
                <button
                  type="button"
                  onClick={onLockApp}
                  title={lang === 'bn' ? 'লক ও লগআউট' : 'Logout / Lock'}
                  className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 hover:bg-rose-500/20 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : !authPanelOpen ? (
          /* Expanded Sidebar: Primary Navigation Menu + Pinned Account Footer */
          <div className="flex-1 flex flex-col overflow-hidden">
            <nav
              aria-label="Sidebar navigation"
              className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
            >
              {/* ERP Home Hub & Dashboard Overview Shortcuts */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => handleHomeClick(isDrawer)}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    showErpHub
                      ? 'bg-sky-500/15 border-sky-400/45 text-sky-300'
                      : 'bg-[#0D1426] border-slate-800/90 text-slate-200 hover:bg-[#0F172A] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Home className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {lang === 'bn' ? 'ERP হোম হাব' : 'ERP Home Hub'}
                    </span>
                  </span>
                  {showErpHub && (
                    <span className="text-[10px] font-mono uppercase tracking-wider text-sky-300 shrink-0">
                      {lang === 'bn' ? 'সক্রিয়' : 'Active'}
                    </span>
                  )}
                </button>

                {canProfileAccessTab(activeProfile, 'overview') && (
                  <button
                    type="button"
                    onClick={() => handleNavClick('overview', isDrawer)}
                    className={`w-full min-h-[40px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      !showErpHub && activeTab === 'overview'
                        ? 'bg-cyan-500/15 border-cyan-400/45 text-cyan-300'
                        : 'bg-[#0D1426] border-slate-800/90 text-slate-200 hover:bg-[#0F172A] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <LayoutGrid className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {lang === 'bn' ? 'ড্যাশবোর্ড সামারি' : 'Dashboard Summary'}
                      </span>
                    </span>
                    {!showErpHub && activeTab === 'overview' && (
                      <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 shrink-0">
                        {lang === 'bn' ? 'চালু' : 'Live'}
                      </span>
                    )}
                  </button>
                )}

                {/* Quick Module Search */}
                <div className="relative pt-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-[calc(50%+2px)] -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={navSearch}
                    onChange={(e) => setNavSearch(e.target.value)}
                    aria-label={lang === 'bn' ? 'মডিউল খুঁজুন' : 'Filter navigation modules'}
                    placeholder={lang === 'bn' ? 'মডিউল খুঁজুন...' : 'Filter modules...'}
                    className="w-full min-h-[34px] rounded-lg bg-[#0D1426] border border-slate-800 pl-8 pr-7 py-1.5 text-[11.5px] text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  {navSearch && (
                    <button
                      type="button"
                      onClick={() => setNavSearch('')}
                      aria-label="Clear module filter"
                      className="absolute right-2 top-[calc(50%+2px)] -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Grouped ERP Modules */}
              {(() => {
                const q = navSearch.trim().toLowerCase();
                const renderedGroups = SIDEBAR_NAV_GROUPS.map((group) => {
                  const items = group.tabs
                    .filter((tabId) => canProfileAccessTab(activeProfile, tabId))
                    .map((tabId) => ERP_NAV_ITEMS.find((i) => i.id === tabId))
                    .filter((i): i is NonNullable<typeof i> => Boolean(i))
                    .filter((item) => {
                      if (!q) return true;
                      return (
                        item.labelEn.toLowerCase().includes(q) ||
                        item.labelBn.toLowerCase().includes(q) ||
                        item.shortEn.toLowerCase().includes(q) ||
                        item.id.toLowerCase().includes(q)
                      );
                    });
                  if (items.length === 0) return null;

                  return (
                    <div key={group.id} className="space-y-1">
                      <div className="px-2.5 text-[10px] font-mono uppercase tracking-[0.14em] text-slate-400 font-semibold">
                        {lang === 'bn' ? group.titleBn : group.titleEn}
                      </div>
                      <div className="space-y-0.5">
                        {items.map((item) => {
                          const Icon = item.icon;
                          const isActive = !showErpHub && activeTab === item.id;
                          const badgeCount = getNavBadgeCount(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleNavClick(item.id, isDrawer)}
                              className={`w-full min-h-[40px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                isActive
                                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-300 font-semibold'
                                  : 'border-transparent text-slate-300 hover:bg-[#0F172A] hover:text-white'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <Icon
                                  className={`w-4 h-4 shrink-0 ${
                                    isActive ? 'text-sky-300' : 'text-slate-400'
                                  }`}
                                />
                                <span className="truncate">{getErpNavLabel(item.id, lang)}</span>
                              </span>
                              {badgeCount > 0 && (
                                <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-300 shrink-0">
                                  {badgeCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                }).filter(Boolean);

                if (renderedGroups.length === 0 && q) {
                  return (
                    <div className="rounded-xl bg-[#0D1426] border border-slate-800 px-3 py-4 text-center text-[11px] text-slate-400">
                      {lang === 'bn' ? 'কোনো মডিউল পাওয়া যায়নি' : 'No matching module'}
                    </div>
                  );
                }

                return renderedGroups;
              })()}

              {/* Play Store App Center Row (Screenshot-Matched) */}
              <div className="pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    triggerOpenPlayStoreModal();
                    if (isDrawer) onCloseMobile();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#0D1426] hover:bg-[#0F172A] border border-slate-800/90 flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-sm">
                      <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                        <path fill="#4285F4" d="M3.6 2.3C3.2 2.7 3 3.3 3 4.1v15.8c0 .8.2 1.4.6 1.8l.1.1 8.8-8.8v-.2L3.7 2.2l-.1.1z" />
                        <path fill="#34A853" d="M15.4 15.8l-2.9-2.9v-.2l2.9-2.9.1.1 3.5 2c1 .6 1 1.5 0 2.1l-3.5 2-.1-.2z" />
                        <path fill="#FBBC05" d="M15.5 15.7l-3-3-8.9 8.9c.3.3.9.4 1.6 0l10.3-5.9z" />
                        <path fill="#EA4335" d="M15.5 8.3L5.2 2.4c-.7-.4-1.3-.3-1.6 0l8.9 8.9 3-3z" />
                      </svg>
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {lang === 'bn' ? 'প্লে স্টোর অ্যাপ সেন্টার' : 'Play Store App Center'}
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate">
                        {lang === 'bn' ? 'অ্যাপ ইনস্টল, আপডেট ও লিঙ্ক' : 'Install, Update & Share Link'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">Store</span>
                </button>
              </div>
            </nav>

            {/* Compact Account / Login & Password Footer */}
            <div className="border-t border-slate-800/90 p-3 bg-[#080D1A] shrink-0 space-y-2">
              {authSession.unlocked ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthPanelOpen(true);
                      setErrorMsg(null);
                    }}
                    className="w-full min-h-[42px] px-2.5 py-2 rounded-xl bg-[#0D1426] hover:bg-[#0F172A] border border-slate-800/90 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {authSession.fullName || authSession.operatorName}
                        </div>
                        <div className="text-[10.5px] font-mono text-emerald-300 truncate">
                          @{authSession.operatorName}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowSignedInForgot(true);
                        setAuthPanelOpen(true);
                      }}
                      className="min-h-[36px] px-2 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium text-amber-300 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'bn' ? 'পাসওয়ার্ড' : 'Password'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLockApp}
                      className="min-h-[36px] px-2 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-[11px] font-medium text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'bn' ? 'লগআউট' : 'Logout'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => switchPanel('login')}
                    className="min-h-[38px] px-2.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'লগইন' : 'Login'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPanel('forgot')}
                    className="min-h-[38px] px-2.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'পাসওয়ার্ড' : 'Forgot'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Expanded Sidebar: Account, Login & Password Recovery Panel */
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/90">
              <button
                type="button"
                onClick={() => {
                  setAuthPanelOpen(false);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-sky-300 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নেভিগেশন মেনু' : 'Back to Menu'}</span>
              </button>
              <span className="text-[11px] font-mono text-slate-400 inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-sky-400" />
                {lang === 'bn' ? 'অ্যাকাউন্ট' : 'Account'}
              </span>
            </div>

            {successMsg && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3 py-2 flex items-start gap-2 text-[11.5px] text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 flex items-start gap-2 text-[11.5px] text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {authSession.unlocked ? (
              /* Signed-in Operator View + Inline Forgot/Reset Password + Logout */
              <div className="space-y-3">
                <div className="rounded-xl bg-[#0D1426] border border-emerald-500/35 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400/25 to-sky-500/30 border border-emerald-400/50 flex items-center justify-center text-emerald-300 shrink-0">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {authSession.fullName || authSession.operatorName}
                      </div>
                      <div className="text-[10.5px] font-mono text-emerald-300 truncate">
                        @{authSession.operatorName} ·{' '}
                        {activeProfile?.designationBn
                          ? activeProfile.designationBn
                          : authSession.role === 'share_partner'
                          ? 'Share Partner'
                          : authSession.role === 'staff'
                          ? 'Field Staff'
                          : authSession.role === 'member'
                          ? authSession.accountRole || 'User Account'
                          : 'Admin'}
                      </div>
                    </div>
                  </div>

                  {(authSession.email || authSession.staffPhone || authSession.areaZone) && (
                    <div className="text-[11px] text-slate-300 space-y-0.5 pt-2 border-t border-slate-800">
                      {authSession.email && <div className="truncate">{authSession.email}</div>}
                      {authSession.staffPhone && (
                        <div className="font-mono">{authSession.staffPhone}</div>
                      )}
                      {authSession.areaZone && <div>Zone: {authSession.areaZone}</div>}
                    </div>
                  )}

                  <div className="pt-1 flex flex-col gap-1.5">
                    {onOpenProfileSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenProfileSettings();
                          if (isDrawer) onCloseMobile();
                        }}
                        className="min-h-[38px] w-full py-2 px-3 rounded-xl bg-[#00D4FF] hover:bg-cyan-300 text-slate-950 text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'প্রোফাইল সেটিংস' : 'Profile Settings'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onOpenMyDashboard();
                        if (isDrawer) onCloseMobile();
                      }}
                      className="min-h-[38px] w-full py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'আমার ড্যাশবোর্ড' : 'My Dashboard'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSignedInForgot((v) => !v);
                        setErrorMsg(null);
                      }}
                      className="min-h-[38px] w-full py-2 px-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-amber-200 text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-amber-300" />
                      <span>
                        {lang === 'bn'
                          ? 'পাসওয়ার্ড পরিবর্তন / ভুলে গেছেন?'
                          : 'Password Reset / Forgot'}
                      </span>
                    </button>
                  </div>
                </div>

                {showSignedInForgot && (
                  <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3">
                    {renderForgotPasswordForm()}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onLockApp();
                    setShowSignedInForgot(false);
                  }}
                  className="min-h-[40px] w-full py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'লগআউট করুন' : 'Logout / Lock Session'}</span>
                </button>
              </div>
            ) : (
              /* Signed-out View: Primary 2 Systems (Login System + Password Forget System) */
              <div className="space-y-3.5">
                {/* Primary Switcher: Login vs Forgot Password */}
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0D1426] border border-slate-800 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => switchPanel('login')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      panel === 'login' || panel === 'register' || panel === 'staff'
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'লগইন' : 'Login'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPanel('forgot')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      panel === 'forgot'
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'পাসওয়ার্ড ভুলে গেলে' : 'Forgot Pass'}</span>
                  </button>
                </div>

                {panel === 'forgot' ? (
                  renderForgotPasswordForm()
                ) : panel === 'register' ? (
                  <form onSubmit={handleRegisterSubmit} className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-cyan-300">
                        {lang === 'bn' ? 'নতুন অ্যাকাউন্ট' : 'Create Account'}
                      </span>
                      <button
                        type="button"
                        onClick={() => switchPanel('login')}
                        className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                      >
                        {lang === 'bn' ? '← লগইন' : '← Back to Login'}
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder={lang === 'bn' ? 'পুরো নাম *' : 'Full Name *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <input
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder={lang === 'bn' ? 'ইউজারনেম * (karim.isp)' : 'Username *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder={lang === 'bn' ? 'ইমেইল' : 'Email'}
                        className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 pl-8 pr-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder={lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                        className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 pl-8 pr-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={regRole}
                        onChange={(e) => setRegRole(e.target.value)}
                        className="rounded-lg bg-[#0F172A] border border-slate-700/80 px-2 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      >
                        <option value="Operator">Operator</option>
                        <option value="Technician">Technician</option>
                        <option value="Network Engineer">Engineer</option>
                        <option value="Supervisor">Supervisor</option>
                        <option value="Billing Admin">Billing</option>
                      </select>
                      <input
                        type="text"
                        value={regAreaZone}
                        onChange={(e) => setRegAreaZone(e.target.value)}
                        placeholder="Area Zone"
                        className="rounded-lg bg-[#0F172A] border border-slate-700/80 px-2 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder={lang === 'bn' ? 'পাসওয়ার্ড (৬+ অক্ষর) *' : 'Password (6+ chars) *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder={lang === 'bn' ? 'নিশ্চিত পাসওয়ার্ড *' : 'Confirm Password *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create Account'}</span>
                    </button>
                  </form>
                ) : panel === 'staff' ? (
                  <form onSubmit={handleFieldStaffJoin} className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-300">
                        {lang === 'bn' ? 'ফিল্ড টিম জয়েন' : 'Field Team Join'}
                      </span>
                      <button
                        type="button"
                        onClick={() => switchPanel('login')}
                        className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                      >
                        {lang === 'bn' ? '← লগইন' : '← Back to Login'}
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={staffInviteCode}
                      onChange={(e) => setStaffInviteCode(e.target.value.toUpperCase())}
                      placeholder="Team Code (DIP-4829)"
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono uppercase text-cyan-300 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <input
                      type="text"
                      required
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder={lang === 'bn' ? 'আপনার নাম *' : 'Full Name *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <input
                      type="tel"
                      required
                      value={staffPhone}
                      onChange={(e) => setStaffPhone(e.target.value)}
                      placeholder={lang === 'bn' ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                      className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={staffRole}
                        onChange={(e) => setStaffRole(e.target.value as FieldStaffRole)}
                        className="rounded-lg bg-[#0F172A] border border-slate-700/80 px-2 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                      >
                        <option value="Technician">Technician</option>
                        <option value="Splicer">Splicer</option>
                        <option value="Line Man">Line Man</option>
                        <option value="Supervisor">Supervisor</option>
                      </select>
                      <div className="relative">
                        <MapPin className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={staffZone}
                          onChange={(e) => setStaffZone(e.target.value)}
                          placeholder="Zone"
                          className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 pl-6 pr-2 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'টিমে জয়েন করুন' : 'Join Field Team'}</span>
                    </button>
                  </form>
                ) : (
                  /* Login System Form */
                  <form onSubmit={handleLoginSubmit} className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-300">
                        {lang === 'bn' ? 'ইউজারনেম বা ইমেইল' : 'Username or Email'}
                      </label>
                      <div className="relative">
                        <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="admin"
                          className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 pl-8 pr-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-medium text-slate-300">
                          {lang === 'bn' ? 'পাসওয়ার্ড' : 'Password'}
                        </label>
                        <button
                          type="button"
                          onClick={() => switchPanel('forgot')}
                          className="text-[11px] text-amber-300 hover:text-amber-200 underline cursor-pointer"
                        >
                          {lang === 'bn' ? 'ভুলে গেছেন?' : 'Forgot?'}
                        </button>
                      </div>
                      <div className="relative">
                        <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded-lg bg-[#0F172A] border border-slate-700/80 pl-8 pr-8 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-[11px] text-slate-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberDevice}
                          onChange={(e) => setRememberDevice(e.target.checked)}
                          className="rounded border-[#3B488C] bg-[#0F172A]"
                        />
                        <span>
                          {lang === 'bn' ? 'এই ডিভাইসে মনে রাখুন' : 'Remember on this device'}
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={verifyLiveOlt}
                          onChange={(e) => setVerifyLiveOlt(e.target.checked)}
                          className="rounded border-[#3B488C] bg-[#0F172A]"
                        />
                        <span className="truncate">
                          {lang === 'bn'
                            ? `লাইভ OLT (${mgmtIp}) যাচাই`
                            : `Verify with Live OLT (${mgmtIp})`}
                        </span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-60 text-xs font-semibold text-white shadow cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {submitting
                          ? lang === 'bn'
                            ? 'যাচাই হচ্ছে...'
                            : 'Signing in...'
                          : lang === 'bn'
                          ? 'লগইন করুন'
                          : 'Sign In'}
                      </span>
                    </button>

                    <div className="rounded-lg bg-[#0F172A] border border-slate-700/80 p-2.5 text-[11px] text-slate-300 space-y-2">
                      {!customAuth ? (
                        <div>
                          <span className="text-cyan-300 font-semibold">
                            {lang === 'bn' ? 'ডিফল্ট:' : 'Default:'}
                          </span>{' '}
                          <code className="font-mono text-white">admin</code> /{' '}
                          <code className="font-mono text-white">admin</code>
                        </div>
                      ) : (
                        <div className="text-emerald-300">
                          {lang === 'bn'
                            ? `কাস্টম লগইন সক্রিয় (${customAuth.username})`
                            : `Custom login active (${customAuth.username})`}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                        <button
                          type="button"
                          onClick={() => switchPanel('register')}
                          className="text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                        >
                          {lang === 'bn' ? '+ নতুন অ্যাকাউন্ট' : '+ Create Account'}
                        </button>
                        <button
                          type="button"
                          onClick={() => switchPanel('staff')}
                          className="text-emerald-300 hover:text-emerald-200 underline cursor-pointer"
                        >
                          {lang === 'bn' ? 'ফিল্ড জয়েন' : 'Field Join'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Responsive Sidebar */}
      <aside
        aria-label="Desktop sidebar navigation"
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 z-40 ${
          collapsed ? 'w-[58px]' : 'w-72'
        }`}
      >
        {renderSidebarContent('desktop')}
      </aside>

      {/* Mobile & Tablet Slide-Over Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile navigation drawer"
            className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl"
          >
            {renderSidebarContent('mobile-drawer')}
          </aside>
        </div>
      )}
    </>
  );
});
