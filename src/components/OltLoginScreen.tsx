import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Moon,
  Phone,
  Server,
  ShieldCheck,
  Sun,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FieldStaffRole, NavTab, OltSystemInfo, UserAccountProfile } from '../types/olt';
import {
  AppSessionRole,
  clearCustomOltCredentials,
  getStoredOltAuth,
  loginRegisteredUserAccount,
  registerUserAccount,
  setCustomOltCredentials,
  verifyOltAppCredentials,
} from '../utils/oltAuth';
import { getErpNavLabel } from '../utils/navItems';
import type { AppTheme } from '../utils/theme';
import { ErpOrbitalHub } from './ErpOrbitalHub';
import { PWAInstallButton } from './PWAInstallButton';

interface OltLoginScreenProps {
  systemInfo: OltSystemInfo;
  oltPortalUrl: string;
  primaryCustomerUrl?: string;
  lang: 'en' | 'bn';
  onToggleLang: () => void;
  theme: AppTheme;
  onToggleTheme: () => void;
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
}

export const OltLoginScreen: React.FC<OltLoginScreenProps> = ({
  systemInfo,
  oltPortalUrl,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  onLoginSuccess,
}) => {
  const [customAuth, setCustomAuth] = useState(() => getStoredOltAuth());
  const [username, setUsername] = useState(() => getStoredOltAuth()?.username || 'admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyLiveOlt, setVerifyLiveOlt] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick first-time custom password modal/drawer toggle
  const [showSetCustom, setShowSetCustom] = useState(false);
  const [newCustomUser, setNewCustomUser] = useState('adminisp');
  const [newCustomPass, setNewCustomPass] = useState('');
  const [confirmCustomPass, setConfirmCustomPass] = useState('');
  const [customSavedBanner, setCustomSavedBanner] = useState<string | null>(null);

  // Field Staff Onboarding / Join Mode (auto-activated via ?join=CODE)
  const initialJoinCode = (() => {
    try {
      const code = new URLSearchParams(window.location.search).get('join');
      return code && code.trim() ? code.trim().toUpperCase() : '';
    } catch {
      return '';
    }
  })();
  const [loginMode, setLoginMode] = useState<'login' | 'register' | 'staff'>(
    initialJoinCode ? 'staff' : 'login'
  );
  const [staffInviteCode, setStaffInviteCode] = useState(initialJoinCode);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<FieldStaffRole>('Technician');
  const [staffZone, setStaffZone] = useState('Bhola Sadar');

  // Personal Account Registration state
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regRole, setRegRole] = useState('Operator');
  const [regAreaZone, setRegAreaZone] = useState('Bhola Sadar');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  const [selectedTargetTab, setSelectedTargetTab] = useState<NavTab | null>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const loginCardRef = useRef<HTMLDivElement>(null);

  const customSet = customAuth !== null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!username.trim() || !password) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে Username এবং Password লিখুন।'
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
        const data = await resp.json();
        if (data.ok) {
          onLoginSuccess(username.trim(), rememberDevice, {
            targetTab: selectedTargetTab || undefined,
          });
          return;
        }
        setErrorMsg(
          data.error ||
            (lang === 'bn'
              ? 'লাইভ OLT লগইন সফল হয়নি। Local Password ব্যবহার করে দেখুন।'
              : 'Live OLT verification failed. Try Local Password mode.')
        );
        return;
      }

      // First check server-registered user accounts (supports username or email)
      const registeredRes = await loginRegisteredUserAccount(username, password);
      if (registeredRes.ok && registeredRes.user) {
        onLoginSuccess(registeredRes.user.username, rememberDevice, {
          role: 'member',
          profile: registeredRes.user,
          staffPhone: registeredRes.user.phone || undefined,
          targetTab: selectedTargetTab || 'my-dashboard',
        });
        return;
      }

      const result = await verifyOltAppCredentials(username, password);
      if (result.valid) {
        onLoginSuccess(result.normalizedUser, rememberDevice, {
          targetTab: selectedTargetTab || undefined,
        });
      } else if (customSet && customAuth) {
        setErrorMsg(
          lang === 'bn'
            ? `ভুল পাসওয়ার্ড! কাস্টম ইউজারনেম "${customAuth.username}" সক্রিয় আছে অথবা নিবন্ধিত অ্যাকাউন্টের পাসওয়ার্ড দিন।`
            : `Invalid password! Check your registered credentials or active admin account "${customAuth.username}".`
        );
      } else {
        setErrorMsg(
          lang === 'bn'
            ? 'ভুল Username বা Password! নতুন অ্যাকাউন্ট খুলতে "Create Account" ট্যাবে যান (অ্যাডমিন: admin / admin)।'
            : 'Invalid Username or Password. Switch to "Create Account" to register or use admin / admin.'
        );
      }
    } catch {
      setErrorMsg(
        lang === 'bn'
          ? 'লগইন যাচাই করতে সমস্যা হয়েছে।'
          : 'Failed to verify credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!regFullName.trim() || !regUsername.trim() || !regPassword) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে নাম, ইউজারনেম এবং পাসওয়ার্ড দিন।'
          : 'Please enter Full Name, Username, and Password.'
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
        lang === 'bn'
          ? 'দুইবারের পাসওয়ার্ড মিলেনি।'
          : 'Passwords do not match.'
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
            (lang === 'bn' ? 'রেজিস্ট্রেশন সম্পন্ন করা যায়নি।' : 'Registration failed.')
        );
        return;
      }

      onLoginSuccess(res.user.username, rememberDevice, {
        role: 'member',
        profile: res.user,
        staffPhone: res.user.phone || undefined,
        targetTab: selectedTargetTab || 'my-dashboard',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveInitialCustomPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newCustomPass.length < 4) {
      setErrorMsg(
        lang === 'bn'
          ? 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।'
          : 'Password must be at least 4 characters.'
      );
      return;
    }
    if (newCustomPass !== confirmCustomPass) {
      setErrorMsg(
        lang === 'bn'
          ? 'দুইবারের পাসওয়ার্ড মিলেনি!'
          : 'Passwords do not match.'
      );
      return;
    }
    const saved = await setCustomOltCredentials(newCustomUser, newCustomPass);
    setCustomAuth(saved);
    setUsername(saved.username);
    setPassword('');
    setNewCustomPass('');
    setConfirmCustomPass('');
    setShowSetCustom(false);
    setCustomSavedBanner(
      lang === 'bn'
        ? `নতুন পাসওয়ার্ড সেট হয়েছে (${saved.username})! এখন পাসওয়ার্ড দিয়ে Login করুন।`
        : `Custom OLT password saved for ${saved.username}. Enter it below to login.`
    );
  };

  const handleResetToDefaultCredentials = () => {
    clearCustomOltCredentials();
    setCustomAuth(null);
    setUsername('admin');
    setPassword('');
    setErrorMsg(null);
    setCustomSavedBanner(
      lang === 'bn'
        ? 'ডিফল্ট লগইন (admin / admin) রিস্টোর হয়েছে! এখন admin ও admin দিয়ে লগইন করুন।'
        : 'Default credentials restored! You can now log in with admin / admin.'
    );
  };

  const handleFieldStaffJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!staffInviteCode.trim() || !staffName.trim() || !staffPhone.trim()) {
      setErrorMsg(
        lang === 'bn'
          ? 'অনুগ্রহ করে টিম কোড, আপনার নাম এবং মোবাইল নম্বর লিখুন।'
          : 'Please enter Team Invite Code, Full Name, and Mobile Number.'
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
      const data = await resp.json();
      if (!data.ok || !data.staffMember) {
        setErrorMsg(
          data.error ||
            (lang === 'bn'
              ? 'টিম কোড সঠিক নয় বা জয়েন করতে ব্যর্থ হয়েছে।'
              : 'Invalid invite code or unable to join team.')
        );
        return;
      }

      onLoginSuccess(data.staffMember.name, rememberDevice, {
        role: 'staff',
        staffId: data.staffMember.id,
        staffPhone: data.staffMember.phone,
      });
    } catch {
      setErrorMsg(
        lang === 'bn'
          ? 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।'
          : 'Unable to reach server for field join.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
      {/* Subtle Background Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(14,165,233,0.12),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(56,189,248,0.09),transparent_45%)]"
      />

      {/* Top Strip (Responsive + Theme & Language Controls) */}
      <div className="relative z-10 max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg width="32" height="22" viewBox="0 0 36 26" fill="none" aria-hidden="true" className="shrink-0">
            <path
              d="M14 2L3 13L14 24L18.5 19.5L12 13L18.5 6.5L14 2Z"
              fill="url(#login_cdata_orange)"
            />
            <path
              d="M21 5L14 12L21 19L24.5 15.5L21 12L24.5 8.5L21 5Z"
              fill="#38BDF8"
            />
            <defs>
              <linearGradient
                id="login_cdata_orange"
                x1="3"
                y1="2"
                x2="18.5"
                y2="24"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="#FB923C" />
                <stop offset="1" stopColor="#EA580C" />
              </linearGradient>
            </defs>
          </svg>
          <div className="min-w-0">
            <div className="font-display text-sm sm:text-base font-bold tracking-tight text-white leading-none truncate">
              ERP OLT System · {systemInfo.model}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums truncate">
              Host: {systemInfo.hostname} · {systemInfo.mgmtIp}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={theme === 'dark' ? (lang === 'bn' ? 'লাইট মোড' : 'Light Mode') : (lang === 'bn' ? 'ডার্ক মোড' : 'Dark Mode')}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 cursor-pointer transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-indigo-400" />
            )}
            <span>
              {theme === 'dark'
                ? lang === 'bn'
                  ? 'লাইট'
                  : 'Light'
                : lang === 'bn'
                ? 'ডার্ক'
                : 'Dark'}
            </span>
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1447] hover:bg-[#241C5E] border border-[#322973] text-xs font-medium text-slate-200 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-cyan-400" />
            <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Left Orbital ERP OLT System Hub + Right Login Card */}
      <div className="relative z-10 w-full max-w-6xl mx-auto my-auto py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7">
          <ErpOrbitalHub
            mode="login"
            lang={lang}
            selectedTab={selectedTargetTab}
            onSelectSystem={(tab) => {
              setSelectedTargetTab(tab);
              if (tab === 'field-staff' && staffInviteCode) {
                setLoginMode('staff');
              } else if (loginMode === 'staff') {
                setLoginMode('login');
              }
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                loginCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }
              setTimeout(() => passwordInputRef.current?.focus(), 140);
            }}
            oltPortalUrl={oltPortalUrl}
            primaryCustomerUrl={primaryCustomerUrl}
            compact
          />
        </div>

        <div ref={loginCardRef} className="lg:col-span-5 w-full max-w-md mx-auto">
          <div className="rounded-2xl bg-[#181242]/95 border border-[#342A78] shadow-2xl overflow-hidden backdrop-blur-md">
            {/* C-Data Accent Top Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-orange-500 via-violet-500 to-cyan-400" />

          <div className="p-6 sm:p-7 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-orange-500/20 to-violet-500/25 border border-violet-400/35 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6 text-cyan-300" />
              </div>
              <h1 className="text-lg font-semibold text-white pt-1">
                {lang === 'bn'
                  ? 'OLT ওয়েব ম্যানেজমেন্ট লগইন'
                  : 'OLT Web Management Login'}
              </h1>
              <p className="text-xs text-[#9E97C8]">
                {lang === 'bn'
                  ? 'আপনার C-Data OLT ড্যাশবোর্ডে প্রবেশ করতে Username এবং Password দিন'
                  : 'Enter your OLT operator username and password to access the chassis'}
              </p>
            </div>

            {/* Hardware Identity Pill-free Summary Strip */}
            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] px-3 py-2 flex items-center justify-between text-[11px] font-mono text-[#B5AFDA] tabular-nums">
              <span className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-emerald-400" />
                {systemInfo.model}
              </span>
              <span>SN: {systemInfo.serialNumber}</span>
            </div>

            {/* Mode Switcher: Sign In vs Create Account vs Field Staff Join */}
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#110C2E] border border-[#2A2260] p-1 text-[11px] sm:text-xs">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('login');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                  loginMode === 'login'
                    ? 'bg-violet-600 text-white shadow'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{lang === 'bn' ? 'লগইন' : 'Sign In'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMode('register');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                  loginMode === 'register'
                    ? 'bg-cyan-600 text-white shadow'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{lang === 'bn' ? 'রেজিস্টার' : 'Register'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMode('staff');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1 py-2 px-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                  loginMode === 'staff'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{lang === 'bn' ? 'ফিল্ড জয়েন' : 'Field Join'}</span>
              </button>
            </div>

            {selectedTargetTab && (
              <div className="rounded-lg bg-cyan-500/15 border border-cyan-400/50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-cyan-100">
                <span className="flex items-center gap-2 min-w-0">
                  <Compass className="w-4 h-4 text-cyan-300 shrink-0" />
                  <span className="truncate">
                    {lang === 'bn'
                      ? `লগইন করলে সরাসরি "${getErpNavLabel(selectedTargetTab, 'bn')}" চালু হবে`
                      : `Opens "${getErpNavLabel(selectedTargetTab, 'en')}" right after login`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTargetTab(null)}
                  aria-label="Clear selected module"
                  className="p-0.5 rounded hover:bg-white/10 text-cyan-200 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {customSavedBanner && (
              <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-3 py-2.5 flex items-start gap-2 text-xs text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{customSavedBanner}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2.5 flex items-start gap-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {loginMode === 'register' ? (
              <form onSubmit={handleRegisterAccount} className="space-y-3">
                <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/30 px-3 py-2 text-[11.5px] text-cyan-200">
                  {lang === 'bn'
                    ? 'আপনার নিজস্ব ইউজার অ্যাকাউন্ট তৈরি করুন — লগইনের পর ব্যক্তিগত কাজের ড্যাশবোর্ড, শিফট নোট এবং ফিল্ড টাস্ক পাবেন।'
                    : 'Create your own account to unlock your personal work dashboard, daily shift notes, and task tracker.'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'পুরো নাম *' : 'Full Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: করিম আহমেদ' : 'Full Name'}
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'ইউজারনেম *' : 'Username *'}
                    </label>
                    <input
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="karim.isp"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'ইমেইল' : 'Email'}
                    </label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="user@isp.net"
                        className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-2 text-xs text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'মোবাইল নম্বর' : 'Phone'}
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-2 text-xs font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'পদবি / রোল' : 'Role'}
                    </label>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value)}
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    >
                      <option value="Operator">Operator (অপারেটর)</option>
                      <option value="Technician">Technician (টেকনিশিয়ান)</option>
                      <option value="Network Engineer">Network Engineer</option>
                      <option value="Supervisor">Supervisor (সুপারভাইজার)</option>
                      <option value="Billing Admin">Billing Admin</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'এলাকা / জোন' : 'Area Zone'}
                    </label>
                    <input
                      type="text"
                      value={regAreaZone}
                      onChange={(e) => setRegAreaZone(e.target.value)}
                      placeholder="Bhola Sadar"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'পাসওয়ার্ড (৬+ অক্ষর) *' : 'Password (6+ chars) *'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'নিশ্চিত পাসওয়ার্ড *' : 'Confirm Password *'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#B5AFDA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    className="rounded border-[#4A3F9E] bg-[#110C2E]"
                  />
                  <span>
                    {lang === 'bn'
                      ? 'এই ডিভাইসে অ্যাকাউন্ট মনে রাখুন'
                      : 'Keep me signed in on this device'}
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-violet-600 hover:from-cyan-500 hover:to-violet-500 disabled:opacity-60 text-sm font-semibold text-white shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {submitting
                      ? lang === 'bn'
                        ? 'অ্যাকাউন্ট তৈরি হচ্ছে...'
                        : 'Creating Account...'
                      : lang === 'bn'
                      ? 'অ্যাকাউন্ট তৈরি ও ড্যাশবোর্ডে প্রবেশ করুন'
                      : 'Create Account & Open My Dashboard'}
                  </span>
                </button>
              </form>
            ) : loginMode === 'staff' ? (
              <form onSubmit={handleFieldStaffJoin} className="space-y-3.5">
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-[11.5px] text-emerald-200">
                  অ্যাডমিনের দেওয়া <strong>Team Join Code</strong> দিয়ে যুক্ত হলে আপনি ফিল্ডে লাইভ OLT সিগন্যাল, কাস্টমার তথ্য দেখতে এবং কাজ শেষে সমস্যা সমাধান যাচাই করতে পারবেন।
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#C4BEE8]">
                    {lang === 'bn' ? 'টিম জয়েন কোড (Team Code)' : 'Team Invite Code'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={staffInviteCode}
                      onChange={(e) => setStaffInviteCode(e.target.value.toUpperCase())}
                      placeholder="DIP-4829"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-3 py-2 text-sm font-mono uppercase tracking-wider text-cyan-300 placeholder:text-[#6D659C] focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'আপনার নাম (Full Name)' : 'Full Name'}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={staffName}
                        onChange={(e) => setStaffName(e.target.value)}
                        placeholder="যেমন: সাওন / হোসেন"
                        className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-3 py-2 text-xs text-white placeholder:text-[#6D659C] focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'মোবাইল নম্বর (Phone)' : 'Mobile Number'}
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={staffPhone}
                        onChange={(e) => setStaffPhone(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-3 py-2 text-xs font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'দায়িত্ব / পদবি (Role)' : 'Field Role'}
                    </label>
                    <select
                      value={staffRole}
                      onChange={(e) => setStaffRole(e.target.value as FieldStaffRole)}
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                    >
                      <option value="Technician">Technician (টেকনিশিয়ান)</option>
                      <option value="Splicer">Splicer (ফাইবার স্প্লাইসার)</option>
                      <option value="Line Man">Line Man (লাইনম্যান)</option>
                      <option value="Supervisor">Supervisor (সুপারভাইজার)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#C4BEE8]">
                      {lang === 'bn' ? 'এলাকা / জোন (Zone)' : 'Area / Zone'}
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={staffZone}
                        onChange={(e) => setStaffZone(e.target.value)}
                        placeholder="Bhola Sadar / Bapta"
                        className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-3 py-2 text-xs text-white placeholder:text-[#6D659C] focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#B5AFDA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                    className="rounded border-[#4A3F9E] bg-[#110C2E]"
                  />
                  <span>
                    {lang === 'bn'
                      ? 'এই মোবাইলে লগইন মনে রাখুন'
                      : 'Remember me on this phone'}
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-60 text-sm font-semibold text-white shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>
                    {submitting
                      ? lang === 'bn'
                        ? 'যুক্ত করা হচ্ছে...'
                        : 'Joining Team...'
                      : lang === 'bn'
                      ? 'ফিল্ড টিমে জয়েন করুন'
                      : 'Join Field Team'}
                  </span>
                </button>
              </form>
            ) : !showSetCustom ? (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#C4BEE8]">
                    {lang === 'bn' ? 'ইউজারনেম (Username)' : 'Username'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-3 py-2.5 text-sm font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#C4BEE8]">
                    {lang === 'bn' ? 'পাসওয়ার্ড (Password)' : 'Password'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={passwordInputRef}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] pl-9 pr-10 py-2.5 text-sm font-mono text-white placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8B83B8] hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-0.5 text-xs text-[#B5AFDA]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                      className="rounded border-[#4A3F9E] bg-[#110C2E]"
                    />
                    <span>
                      {lang === 'bn'
                        ? 'এই ডিভাইসে লগইন মনে রাখুন (Remember Session)'
                        : 'Keep me logged in on this device'}
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={verifyLiveOlt}
                      onChange={(e) => setVerifyLiveOlt(e.target.checked)}
                      className="rounded border-[#4A3F9E] bg-[#110C2E]"
                    />
                    <span>
                      {lang === 'bn'
                        ? `সরাসরি লাইভ OLT (${systemInfo.mgmtIp}) দিয়ে যাচাই করুন`
                        : `Verify directly with Live OLT (${systemInfo.mgmtIp})`}
                    </span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 disabled:opacity-60 text-sm font-semibold text-white shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {submitting
                      ? lang === 'bn'
                        ? 'যাচাই করা হচ্ছে...'
                        : 'Verifying...'
                      : lang === 'bn'
                      ? 'OLT ড্যাশবোর্ডে লগইন করুন'
                      : 'Login to OLT System'}
                  </span>
                </button>

                {/* First-Time Default Credentials Notice + Setup Button */}
                <div className="rounded-xl bg-[#110C2E] border border-[#2B2261] p-3 text-[11.5px] space-y-2">
                  {!customSet ? (
                    <div className="text-[#C4BEE8] leading-relaxed">
                      <span className="text-cyan-300 font-semibold">
                        {lang === 'bn' ? 'প্রথমবার ডিফল্ট লগইন:' : 'Default First-Time Login:'}
                      </span>{' '}
                      Username: <code className="font-mono text-white">admin</code> · Password:{' '}
                      <code className="font-mono text-white">admin</code>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-emerald-300 font-medium">
                        {lang === 'bn'
                          ? `কাস্টম পাসওয়ার্ড সক্রিয় (${customAuth?.username})`
                          : `Custom login active (${customAuth?.username})`}
                      </span>
                      <button
                        type="button"
                        onClick={handleResetToDefaultCredentials}
                        className="text-amber-300 hover:text-amber-200 underline font-medium cursor-pointer"
                      >
                        {lang === 'bn'
                          ? 'ডিফল্ট (admin / admin) রিসেট করুন'
                          : 'Reset to Default (admin / admin)'}
                      </button>
                    </div>
                  )}

                  {!customSet && (
                    <button
                      type="button"
                      onClick={() => setShowSetCustom(true)}
                      className="text-violet-300 hover:text-white underline font-medium cursor-pointer"
                    >
                      {lang === 'bn'
                        ? 'এখনই নিজের কাস্টম Username ও Password সেট করুন →'
                        : 'Set your own custom Username & Password now →'}
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <form onSubmit={handleSaveInitialCustomPassword} className="space-y-3.5 text-xs">
                <div className="font-semibold text-cyan-300">
                  {lang === 'bn'
                    ? 'আপনার নিজস্ব OLT অ্যাপ পাসওয়ার্ড সেট করুন'
                    : 'Set Your Custom OLT Access Credentials'}
                </div>
                <div>
                  <label className="block text-[#C4BEE8] mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={newCustomUser}
                    onChange={(e) => setNewCustomUser(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#C4BEE8] mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    value={newCustomPass}
                    onChange={(e) => setNewCustomPass(e.target.value)}
                    placeholder="Min 4 characters"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#C4BEE8] mb-1">Confirm Password</label>
                  <input
                    type="password"
                    required
                    value={confirmCustomPass}
                    onChange={(e) => setConfirmCustomPass(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSetCustom(false);
                      setErrorMsg(null);
                    }}
                    className="px-3 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    Save Password
                  </button>
                </div>
              </form>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* Footer matching C-Data Web Console */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 text-[11px] font-mono text-[#7C74AA] py-2">
        <span>
          C-Data {systemInfo.model} · Firmware {systemInfo.firmwareVersion} · Protected Access
        </span>
        {primaryCustomerUrl && (
          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 underline"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Customers Web (admin.bhola.net)</span>
          </a>
        )}
      </div>
    </div>
  );
};
