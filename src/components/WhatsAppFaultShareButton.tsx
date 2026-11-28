import React, { useMemo, useState } from 'react';
import { Check, Copy, Eye, MessageCircle, Send, X } from 'lucide-react';
import {
  buildDetailedFaultReport,
  buildWhatsAppDirectTextUrl,
  copyFaultReportToClipboard,
  FaultReportInput,
  getWhatsAppGroupUrl,
} from '../utils/whatsappReport';

interface WhatsAppFaultShareButtonProps {
  reportInput: FaultReportInput;
  compact?: boolean;
  label?: string;
}

export const WhatsAppFaultShareButton: React.FC<WhatsAppFaultShareButtonProps> = ({
  reportInput,
  compact = false,
  label = 'WhatsApp Group-এ সমস্যা পাঠান',
}) => {
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const reportText = useMemo(
    () => buildDetailedFaultReport(reportInput),
    [reportInput]
  );

  const groupUrl = useMemo(() => getWhatsAppGroupUrl(), []);
  const waShareUrl = useMemo(
    () => buildWhatsAppDirectTextUrl(reportText),
    [reportText]
  );

  const handleCopyAndFeedback = () => {
    void copyFaultReportToClipboard(reportText).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }
    });
  };

  return (
    <>
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <a
          href={groupUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleCopyAndFeedback}
          title="লোগো ও বিস্তারিত সমস্যা কপি করে WhatsApp Group-এ খুলুন (Paste করে Send করুন)"
          className={`inline-flex items-center gap-1.5 rounded-lg font-semibold text-white transition-colors ${
            copied
              ? 'bg-emerald-500 border border-emerald-300'
              : 'bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/40'
          } ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'}`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{copied ? 'লোগোসহ কপি হয়েছে! Paste করুন' : label}</span>
        </a>

        <a
          href={waShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleCopyAndFeedback}
          title="লোগোসহ বিস্তারিত লেখা সরাসরি WhatsApp শেয়ার খুলুন"
          className={`inline-flex items-center gap-1 rounded-lg font-medium bg-[#143B2E] hover:bg-[#194E3D] text-emerald-200 border border-emerald-500/40 transition-colors ${
            compact ? 'px-2 py-1 text-[10.5px]' : 'px-2.5 py-1.5 text-[11px]'
          }`}
        >
          <Send className="w-3 h-3 shrink-0" />
          <span>Auto-Text</span>
        </a>

        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          title="WhatsApp Group-এ SMS কেমন দেখাবে তা প্রিভিউ দেখুন"
          className={`inline-flex items-center gap-1 rounded-lg font-medium bg-[#1A254E] hover:bg-[#233269] text-cyan-200 border border-cyan-500/35 transition-colors cursor-pointer ${
            compact ? 'px-2 py-1 text-[10.5px]' : 'px-2.5 py-1.5 text-[11px]'
          }`}
        >
          <Eye className="w-3 h-3 shrink-0" />
          {!compact && <span>SMS প্রিভিউ</span>}
        </button>
      </div>

      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="WhatsApp Group SMS Preview"
          onClick={() => setPreviewOpen(false)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#0B141A] border border-emerald-500/40 shadow-2xl overflow-hidden text-slate-100"
          >
            {/* WhatsApp Style Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#1F2C34] border-b border-emerald-500/25">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    WhatsApp Group SMS প্রিভিউ
                  </div>
                  <div className="text-[10.5px] text-emerald-300 truncate">
                    নিজ নিজ লোগো ও সমস্যা চিহ্নসহ ফরম্যাট করা বার্তা
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Close SMS preview"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Chat Bubble Body */}
            <div className="p-4 bg-[#0B141A]">
              <div className="rounded-xl rounded-tl-none bg-[#005C4B]/90 border border-emerald-400/25 p-3.5 text-[12px] leading-relaxed text-[#E9EDEF] whitespace-pre-wrap font-sans max-h-[58vh] overflow-y-auto shadow-inner">
                {reportText}
              </div>
            </div>

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 bg-[#141E24] border-t border-white/10">
              <button
                type="button"
                onClick={handleCopyAndFeedback}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#233138] hover:bg-[#2E4049] border border-white/15 text-xs font-medium text-slate-100 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>কপি হয়েছে</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-cyan-300" />
                    <span>SMS কপি করুন</span>
                  </>
                )}
              </button>

              <a
                href={waShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleCopyAndFeedback}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#143B2E] hover:bg-[#194E3D] border border-emerald-500/45 text-xs font-semibold text-emerald-200"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Direct Share</span>
              </a>

              <a
                href={groupUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleCopyAndFeedback}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Group-এ পাঠান</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
