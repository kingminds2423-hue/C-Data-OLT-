import React, { useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  ChevronDown,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Network,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  User,
  X,
  Zap,
} from 'lucide-react';

interface UserProfile {
  name: string;
  email: string;
  role: string;
  areaZone: string;
  phone: string;
  avatarUrl?: string;
}

interface ActivityItem {
  id: string;
  timestamp: string;
  title: string;
  description: string;
  type: 'success' | 'warning' | 'info' | 'security';
}

interface UserDashboardLayoutProps {
  userProfile?: UserProfile;
  activities?: ActivityItem[];
  onUpdateProfile?: (profile: UserProfile) => void;
  onNotify?: (msg: string) => void;
  onLogout?: () => void;
}

const DEFAULT_ACTIVITIES: ActivityItem[] = [
  {
    id: 'act-1',
    timestamp: 'Just now',
    title: 'Automatic OLT Telemetry Sync',
    description: 'Synced 4 PON ports, optical Rx/Tx power, and active ONU tables successfully.',
    type: 'success',
  },
  {
    id: 'act-2',
    timestamp: '15 mins ago',
    title: 'Billing Record Merging',
    description: 'Matched 148 subscriber accounts with active PPPoE sessions on FD1204S-B0.',
    type: 'info',
  },
  {
    id: 'act-3',
    timestamp: '1 hour ago',
    title: 'Fiber Cable Core Audit',
    description: 'Verified core-to-customer port allocation; 0 conflicts detected.',
    type: 'success',
  },
  {
    id: 'act-4',
    timestamp: '3 hours ago',
    title: 'Security Session Refreshed',
    description: 'Firebase Auth token verified via secure Bearer session headers.',
    type: 'security',
  },
];

export const UserDashboardLayout: React.FC<UserDashboardLayoutProps> = ({
  userProfile = {
    name: 'Aminul Islam',
    email: 'kingminds2423@gmail.com',
    role: 'Senior Network Admin',
    areaZone: 'Bhola Sadar & Bapta Zone',
    phone: '+880 1712-345678',
  },
  activities = DEFAULT_ACTIVITIES,
  onUpdateProfile,
  onNotify,
  onLogout,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<'dashboard' | 'profile' | 'activity' | 'settings'>('dashboard');
  
  // Profile form state
  const [profile, setProfile] = useState<UserProfile>(userProfile);
  const [savingProfile, setSavingProfile] = useState(false);
  const [darkMode, setDarkMode] = useState(true);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setTimeout(() => {
      setSavingProfile(false);
      if (onUpdateProfile) onUpdateProfile(profile);
      if (onNotify) onNotify('প্রোফাইল সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।');
    }, 400);
  };

  return (
    <div className="min-h-screen flex bg-[#0C0926] text-slate-100 font-sans antialiased selection:bg-cyan-500 selection:text-white">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Close sidebar overlay"
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden cursor-pointer"
          onClick={() => setSidebarOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              setSidebarOpen(false);
            }
          }}
        />
      )}

      {/* Navigation Sidebar */}
      <aside
        aria-label="Dashboard Sidebar"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#120D33] border-r border-[#271E58] flex flex-col transition-transform duration-300 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#271E58]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.3)]">
              <Server className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-white tracking-wide text-sm">OLT Operations</span>
              <span className="block text-[10px] font-mono text-cyan-400">Enterprise Cloud</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 lg:hidden cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setActiveNav('dashboard');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer ${
              activeNav === 'dashboard'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_12px_rgba(6,182,212,0.15)] font-semibold'
                : 'text-[#9E97C8] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 text-cyan-400" />
            <span>Dashboard Overview</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveNav('profile');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer ${
              activeNav === 'profile'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_12px_rgba(6,182,212,0.15)] font-semibold'
                : 'text-[#9E97C8] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <User className="w-4 h-4 text-cyan-400" />
            <span>Profile Settings</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveNav('activity');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer ${
              activeNav === 'activity'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_12px_rgba(6,182,212,0.15)] font-semibold'
                : 'text-[#9E97C8] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4 text-cyan-400" />
            <span>Recent Activity</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveNav('settings');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer ${
              activeNav === 'settings'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_12px_rgba(6,182,212,0.15)] font-semibold'
                : 'text-[#9E97C8] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4 text-cyan-400" />
            <span>System Preferences</span>
          </button>
        </nav>

        {/* User Mini Card at Bottom of Sidebar */}
        <div className="p-3 m-3 rounded-xl bg-[#09061A] border border-[#271E58] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-tr from-purple-500 to-indigo-600 flex items-center justify-center font-bold text-white text-sm shadow">
            {profile.name.charAt(0)}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-semibold text-white truncate">{profile.name}</h3>
            <p className="text-[10px] text-cyan-300 truncate font-mono">{profile.role}</p>
          </div>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Logout"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 cursor-pointer transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="h-16 px-4 sm:px-6 bg-[#120D33]/90 backdrop-blur border-b border-[#271E58] flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 lg:hidden cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#9E97C8]">
              <span className="font-semibold text-white">Dashboard</span>
              <span>/</span>
              <span className="capitalize text-cyan-300 font-mono">{activeNav}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Search Input */}
            <div className="relative hidden md:block">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search network metrics, ONUs..."
                aria-label="Search network metrics"
                className="w-64 rounded-xl bg-[#09061A] border border-[#2F256E] pl-9 pr-4 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400 transition"
              />
            </div>

            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => {
                if (onNotify) onNotify('কোনো নতুন নোটিফিকেশন নেই। সব সিস্টেম স্বাভাবিক আছে।');
              }}
              aria-label="Notifications"
              className="relative p-2 rounded-xl bg-[#09061A] border border-[#2F256E] text-slate-300 hover:text-white cursor-pointer transition"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22D3EE]" />
            </button>

            {/* Dark/Light Toggle */}
            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              aria-label="Toggle dark mode"
              className="p-2 rounded-xl bg-[#09061A] border border-[#2F256E] text-slate-300 hover:text-white cursor-pointer transition"
            >
              {darkMode ? <Moon className="w-4 h-4 text-cyan-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
            </button>
          </div>
        </header>

        {/* Scrollable Main View Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 overflow-y-auto">
          {/* Welcome Banner */}
          <div className="relative rounded-2xl bg-gradient-to-r from-[#181048] via-[#140E3C] to-[#0D092E] border border-[#352B77] p-6 shadow-xl overflow-hidden">
            <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-64 h-64 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 font-mono text-[11px] text-cyan-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Secure Operator Session Active</span>
                </span>
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  স্বাগতম, {profile.name} 👋
                </h1>
                <p className="text-xs sm:text-sm text-[#9E97C8] max-w-xl">
                  আপনার OLT ফাইবার নেটওয়ার্ক, ক্লাউড টেলিমেট্রি এবং সাবস্ক্রাইবার বিলিং ড্যাশবোর্ড সম্পূর্ণ সচল রয়েছে।
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (onNotify) onNotify('টেলিমেট্রি ডেটা রিফ্রেশ করা হয়েছে।');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shadow-lg shadow-cyan-600/25 transition cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Sync Telemetry</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-[#120D33] border border-[#271E58] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#9E97C8]">
                <span>Active PON Ports</span>
                <Network className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-2xl font-bold font-mono text-white">4 / 4 Up</div>
              <div className="text-[11px] text-emerald-400 font-mono">1.25G/1.25G SFP Active</div>
            </div>

            <div className="rounded-2xl bg-[#120D33] border border-[#271E58] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#9E97C8]">
                <span>Online Subscribed ONUs</span>
                <Zap className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-bold font-mono text-emerald-300">148 Active</div>
              <div className="text-[11px] text-[#9E97C8] font-mono">0 LOS Faults reported</div>
            </div>

            <div className="rounded-2xl bg-[#120D33] border border-[#271E58] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#9E97C8]">
                <span>Chassis Temperature</span>
                <Activity className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-bold font-mono text-amber-300">44.0 °C</div>
              <div className="text-[11px] text-[#9E97C8] font-mono">Fan Array 4,800 RPM (Work)</div>
            </div>

            <div className="rounded-2xl bg-[#120D33] border border-[#271E58] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#9E97C8]">
                <span>System Security</span>
                <Lock className="w-4 h-4 text-violet-400" />
              </div>
              <div className="text-2xl font-bold font-mono text-violet-300">RBAC Verified</div>
              <div className="text-[11px] text-[#9E97C8] font-mono">Firebase Auth &amp; Cloud SQL</div>
            </div>
          </div>

          {/* Tab Content Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 7 Cols: Profile Settings Form */}
            <div className="lg:col-span-7 rounded-2xl bg-[#120D33] border border-[#271E58] p-6 space-y-5">
              <div className="flex items-center gap-3 pb-4 border-b border-[#271E58]">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center">
                  <User className="w-5 h-5 text-cyan-300" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">প্রোফাইল সেটিংস ও তথ্যাদি</h2>
                  <p className="text-xs text-[#9E97C8]">আপনার নেটওয়ার্ক অপারেটর প্রোফাইল এবং যোগাযোগের তথ্য আপডেট করুন।</p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[#B5AFDA] font-medium">অপারেটরের নাম</label>
                    <input
                      type="text"
                      value={profile.name}
                      onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                      className="w-full rounded-xl bg-[#09061A] border border-[#2F256E] px-3.5 py-2 text-white font-medium focus:outline-none focus:border-cyan-400"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[#B5AFDA] font-medium">ইমেইল অ্যাড্রেস</label>
                    <input
                      type="email"
                      value={profile.email}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                      className="w-full rounded-xl bg-[#09061A] border border-[#2F256E] px-3.5 py-2 text-white font-medium focus:outline-none focus:border-cyan-400"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[#B5AFDA] font-medium">পদবি / রোল</label>
                    <input
                      type="text"
                      value={profile.role}
                      onChange={(e) => setProfile({ ...profile, role: e.target.value })}
                      className="w-full rounded-xl bg-[#09061A] border border-[#2F256E] px-3.5 py-2 text-white font-medium focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[#B5AFDA] font-medium">এরিয়া / জোন</label>
                    <input
                      type="text"
                      value={profile.areaZone}
                      onChange={(e) => setProfile({ ...profile, areaZone: e.target.value })}
                      className="w-full rounded-xl bg-[#09061A] border border-[#2F256E] px-3.5 py-2 text-white font-medium focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[#B5AFDA] font-medium">মোবাইল নম্বর</label>
                  <input
                    type="text"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    className="w-full rounded-xl bg-[#09061A] border border-[#2F256E] px-3.5 py-2 text-white font-medium focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold shadow-lg shadow-cyan-600/25 transition cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{savingProfile ? 'সংরক্ষণ করা হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Right 5 Cols: Recent Activity Stream */}
            <div className="lg:col-span-5 rounded-2xl bg-[#120D33] border border-[#271E58] p-6 space-y-4">
              <div className="flex items-center justify-between pb-4 border-b border-[#271E58]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-400/40 flex items-center justify-center">
                    <Activity className="w-5 h-5 text-purple-300" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-white">সাম্প্রতিক অ্যাক্টিভিটি</h2>
                    <p className="text-xs text-[#9E97C8]">সিস্টেম ও নেটওয়ার্ক অপারেশনের ইতিহাস</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-purple-500/15 text-purple-200 border border-purple-400/30 text-[10px] font-mono">
                  Live Log
                </span>
              </div>

              <div className="space-y-3">
                {activities.map((act) => (
                  <div key={act.id} className="p-3.5 rounded-xl bg-[#09061A] border border-[#271E58] space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">{act.title}</span>
                      <span className="font-mono text-[10px] text-[#9E97C8]">{act.timestamp}</span>
                    </div>
                    <p className="text-xs text-[#B5AFDA] leading-relaxed">{act.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </main>

        {/* Footer */}
        <footer className="h-14 px-6 bg-[#120D33]/90 border-t border-[#271E58] flex items-center justify-between text-xs text-[#9E97C8]">
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span>C-DATA FD1204S-B0 OLT Cloud Manager</span>
            <span>·</span>
            <span className="text-cyan-400">v2.4 Enterprise</span>
          </div>
          <div>© {new Date().getFullYear()} ISP Network Operations Center</div>
        </footer>
      </div>
    </div>
  );
};
