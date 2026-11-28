import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Plus,
  Search,
  Store,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { CustomerWebLink, OnuDevice } from '../types/olt';
import {
  DEV_PREVIEW_ORIGIN,
  PUBLISHED_APP_ORIGIN,
  PUBLISHED_PLAY_STORE_LINK,
  triggerOpenPlayStoreModal,
} from '../utils/appStoreLinks';
import { PWAInstallButton } from './PWAInstallButton';

interface CustomerWebLinksModalProps {
  primaryCustomerUrl: string;
  customerLinks: CustomerWebLink[];
  onus: OnuDevice[];
  onUpdatePrimaryCustomerUrl: (url: string) => void;
  onAddCustomerLink: (link: CustomerWebLink) => void;
  onDeleteCustomerLink: (id: string) => void;
  onUpdateOnuWebUrl: (onuId: string, url: string) => void;
  onClose: () => void;
}

const SHARED_APP_URL = PUBLISHED_APP_ORIGIN;
const DEV_APP_URL = DEV_PREVIEW_ORIGIN;

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export const CustomerWebLinksModal: React.FC<CustomerWebLinksModalProps> = ({
  primaryCustomerUrl,
  customerLinks,
  onus,
  onUpdatePrimaryCustomerUrl,
  onAddCustomerLink,
  onDeleteCustomerLink,
  onUpdateOnuWebUrl,
  onClose,
}) => {
  const [primaryInput, setPrimaryInput] = useState(primaryCustomerUrl);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [newLabel, setNewLabel] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState<CustomerWebLink['category']>('Customer Portal');
  const [newNote, setNewNote] = useState('');

  const [onuSearch, setOnuSearch] = useState('');
  const [editingOnuId, setEditingOnuId] = useState<string | null>(null);
  const [editingOnuUrl, setEditingOnuUrl] = useState('');
  const [bholaCid, setBholaCid] = useState('320224');

  const bholaDetailsUrl = `https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=${encodeURIComponent(
    bholaCid.trim() || '320224'
  )}#`;

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : SHARED_APP_URL;

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  const handleSavePrimary = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdatePrimaryCustomerUrl(normalizeUrl(primaryInput));
  };

  const handleCreateLink = (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = normalizeUrl(newUrl);
    if (!formatted) return;
    onAddCustomerLink({
      id: `cwl-${Date.now()}`,
      label: newLabel.trim() || 'Customer Web Link',
      url: formatted,
      category: newCategory,
      note: newNote.trim() || undefined,
    });
    setNewLabel('');
    setNewUrl('');
    setNewNote('');
  };

  const filteredOnus = useMemo(() => {
    const q = onuSearch.trim().toLowerCase();
    const list = q
      ? onus.filter(
          (o) =>
            o.name.toLowerCase().includes(q) ||
            o.mac.toLowerCase().includes(q) ||
            o.ip.toLowerCase().includes(q) ||
            o.location.toLowerCase().includes(q) ||
            (o.customerWebUrl || '').toLowerCase().includes(q)
        )
      : onus.filter((o) => Boolean(o.customerWebUrl)).concat(
          onus.filter((o) => !o.customerWebUrl).slice(0, 12)
        );
    return list.slice(0, 20);
  }, [onus, onuSearch]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm sm:text-base font-semibold text-white">
                App Link ও Customers Web Links (গ্রাহক ওয়েব পোর্টাল)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              অ্যাপের লিংক কপি করুন এবং আপনার সকল কাস্টমারের ওয়েব পোর্টাল, বিলিং লিংক বা ONU রাউটার লিংক যুক্ত ও ওপেন করুন
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Section 1: App Links */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Globe className="w-4 h-4 text-emerald-400" />
                <span>App Link (শেয়ারযোগ্য Play Store-স্টাইল অ্যাপ লিংক ও ডাইরেক্ট ওপেন)</span>
              </div>
              <button
                type="button"
                onClick={() => triggerOpenPlayStoreModal()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#01875F] hover:bg-[#029D6F] text-white text-[11px] font-semibold cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Preview Play Store Page</span>
              </button>
            </div>

            {/* Play Store-Style Published App Link */}
            <div className="rounded-lg bg-[#16103D] border border-emerald-500/45 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span>Published App Link (Same as Google Play Store Install Link)</span>
                </div>
                <div className="font-mono text-emerald-200 truncate mt-0.5">
                  {PUBLISHED_PLAY_STORE_LINK}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={PUBLISHED_PLAY_STORE_LINK}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#01875F] hover:bg-[#029D6F] text-white font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Store</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText('play-store-app', PUBLISHED_PLAY_STORE_LINK)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                >
                  {copiedId === 'play-store-app' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'play-store-app' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg bg-[#181242] border border-[#2E2569] p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#9E97C8]">Shared / Published App URL</div>
                  <div className="font-mono text-emerald-300 truncate">{SHARED_APP_URL}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={SHARED_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText('shared-app', SHARED_APP_URL)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                  >
                    {copiedId === 'shared-app' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === 'shared-app' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-[#181242] border border-[#2E2569] p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#9E97C8]">Active / Dev App URL</div>
                  <div className="font-mono text-cyan-300 truncate">
                    {currentOrigin || DEV_APP_URL}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={currentOrigin || DEV_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-white font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText('active-app', currentOrigin || DEV_APP_URL)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                  >
                    {copiedId === 'active-app' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === 'active-app' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>

            <PWAInstallButton variant="card" />

            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-[11px] text-amber-100/90 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>মোবাইল ব্রাউজারে Google 403 বা App Start দেরি হলে করণীয়:</span>
              </div>
              <p className="leading-relaxed">
                ১) <span className="font-mono text-white">aistudio.google.com/...</span> লিংকে <strong>403 Error</strong> দেখালে মোবাইল ব্রাউজারে অন্য Google অ্যাকাউন্ট লগইন আছে অথবা Share সেটিংস <strong>&ldquo;Anyone with the link&rdquo;</strong> করা নেই। সরাসরি উপরের <strong>Shared App URL</strong> (<span className="font-mono text-emerald-300">ais-pre-...run.app</span>) ব্যবহার করুন।
              </p>
              <p className="leading-relaxed">
                ২) <span className="text-cyan-200">&ldquo;Please wait while your application starts...&rdquo;</span> দেখালে Cloud Run কন্টেইনার স্লিপ মোড থেকে জেগে উঠছে (সাধারণত ১০–২০ সেকেন্ড লাগে, তারপর স্বয়ংক্রিয়ভাবে লোড হবে)।
              </p>
            </div>
          </div>

          {/* Section 2: Primary Customers Web Link */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Users className="w-4 h-4 text-violet-400" />
                <span>Main Customers Web Link (গ্রাহক পোর্টাল / বিলিং ওয়েবসাইট)</span>
              </div>
              {primaryCustomerUrl && (
                <a
                  href={primaryCustomerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Customer Portal</span>
                </a>
              )}
            </div>

            <form onSubmit={handleSavePrimary} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={primaryInput}
                onChange={(e) => setPrimaryInput(e.target.value)}
                placeholder="https://portal.yourisp.com বা http://103.158.206.x"
                className="flex-1 min-w-[220px] rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white placeholder:text-[#6E669E]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
              >
                Save Main Link
              </button>
              {primaryCustomerUrl && (
                <button
                  type="button"
                  onClick={() => copyText('primary-cust', primaryCustomerUrl)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                >
                  {copiedId === 'primary-cust' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy</span>
                </button>
              )}
            </form>

            {/* Direct Bhola.net icustomerdetails CID Launcher */}
            <div className="pt-2 border-t border-[#251E58] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[#9E97C8]">
                Bhola.net Customer Details (<span className="font-mono text-cyan-300">icustomerdetails</span>) — CID দিয়ে সরাসরি কাস্টমার প্রোফাইল ওপেন করুন:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={bholaCid}
                  onChange={(e) => setBholaCid(e.target.value)}
                  placeholder="CID (e.g. 320224)"
                  className="w-32 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                />
                <a
                  href={bholaDetailsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open CID {bholaCid.trim() || '320224'}</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText('bhola-cid', bholaDetailsUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                >
                  {copiedId === 'bhola-cid' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy CID Link</span>
                </button>
              </div>
            </div>
          </div>

          {/* Section 3: Custom Customer Web Links Directory */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
            <div className="font-semibold text-white">
              নতুন Customer Web Link যুক্ত করুন (Billing / Portal / Router / Support)
            </div>
            <form onSubmit={handleCreateLink} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                required
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Link Name (e.g. DIP Billing Portal)"
                className="sm:col-span-3 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#6E669E]"
              />
              <input
                type="text"
                required
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://... or http://..."
                className="sm:col-span-4 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white placeholder:text-[#6E669E]"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as CustomerWebLink['category'])}
                className="sm:col-span-2 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
              >
                <option value="Customer Portal">Customer Portal</option>
                <option value="Billing">Billing</option>
                <option value="ONU Router">ONU Router</option>
                <option value="Support">Support</option>
                <option value="Other">Other</option>
              </select>
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Note (optional)"
                className="sm:col-span-2 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white placeholder:text-[#6E669E]"
              />
              <button
                type="submit"
                className="sm:col-span-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </form>

            {customerLinks.length === 0 ? (
              <div className="text-[#9E97C8] py-2">
                এখনো কোনো অতিরিক্ত কাস্টমার ওয়েব লিংক যোগ করা হয়নি। উপরে নাম ও লিংক লিখে Add চাপুন।
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {customerLinks.map((link) => (
                  <div
                    key={link.id}
                    className="rounded-lg bg-[#181242] border border-[#2E2569] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white truncate">{link.label}</span>
                        <span className="text-[10px] font-mono text-violet-300">
                          [{link.category}]
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-cyan-300 truncate">{link.url}</div>
                      {link.note && (
                        <div className="text-[10.5px] text-[#9E97C8] truncate">{link.note}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open link"
                        className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => copyText(link.id, link.url)}
                        title="Copy URL"
                        className="p-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                      >
                        {copiedId === link.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomerLink(link.id)}
                        title="Remove link"
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 4: Per-ONU / Per-Customer Web Links */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">
                  প্রতিটি গ্রাহক / ONU-র নিজস্ব ওয়েব লিংক ({onus.length} Customers)
                </div>
                <div className="text-[11px] text-[#9E97C8]">
                  যেকোনো গ্রাহক বা ONU খুঁজে তাদের রাউটার/বিলিং ওয়েব লিংক সেট বা ওপেন করুন
                </div>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={onuSearch}
                  onChange={(e) => setOnuSearch(e.target.value)}
                  placeholder="Search customer, MAC, IP..."
                  className="w-56 rounded-lg bg-[#181242] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#6E669E]"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                    <th className="py-2 pr-3">Customer / ONU</th>
                    <th className="py-2 pr-3">MAC / IP</th>
                    <th className="py-2 pr-3">Customer Web Link</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#251E58]">
                  {filteredOnus.map((onu) => {
                    const effectiveUrl = onu.customerWebUrl || `http://${onu.ip}`;
                    const isEditing = editingOnuId === onu.id;
                    return (
                      <tr key={onu.id} className="hover:bg-white/[0.03]">
                        <td className="py-2 pr-3">
                          <div className="font-medium text-white">{onu.name}</div>
                          <div className="text-[10.5px] text-[#8D85BA]">
                            {onu.ponPortId} · {onu.location}
                          </div>
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-[#C4BEE8]">
                          <div>{onu.mac}</div>
                          <div className="text-[#8D85BA]">{onu.ip}</div>
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px]">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingOnuUrl}
                                onChange={(e) => setEditingOnuUrl(e.target.value)}
                                placeholder={`http://${onu.ip}`}
                                className="w-52 rounded bg-[#181242] border border-cyan-400 px-2 py-1 text-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateOnuWebUrl(onu.id, normalizeUrl(editingOnuUrl));
                                  setEditingOnuId(null);
                                }}
                                className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <span
                              className={
                                onu.customerWebUrl ? 'text-emerald-300' : 'text-[#8D85BA]'
                              }
                            >
                              {effectiveUrl}
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOnuId(onu.id);
                                setEditingOnuUrl(onu.customerWebUrl || `http://${onu.ip}`);
                              }}
                              className="px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                            >
                              Edit Link
                            </button>
                          )}
                          <a
                            href={effectiveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open</span>
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
