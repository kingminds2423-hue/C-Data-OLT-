import React, { useId } from 'react';
import { NavTab } from '../types/olt';
import type { PortalSectionKey } from './SynchronizedPortalsMatrix';

export interface PortalBrandTheme {
  id: PortalSectionKey;
  code: string;
  gradientFrom: string;
  gradientTo: string;
  accentHex: string;
  cardBorderClass: string;
  topAccentBarClass: string;
  titleAccentClass: string;
  actionButtonClass: string;
  tabActiveClass: string;
  glowShadow: string;
}

export const PORTAL_BRAND_THEMES: Record<PortalSectionKey, PortalBrandTheme> = {
  olt: {
    id: 'olt',
    code: 'OLT-CORE',
    gradientFrom: '#10B981',
    gradientTo: '#06B6D4',
    accentHex: '#34D399',
    cardBorderClass: 'border-emerald-500/40 hover:border-emerald-400/70',
    topAccentBarClass: 'from-emerald-400 via-teal-400 to-cyan-400',
    titleAccentClass: 'text-emerald-300',
    actionButtonClass:
      'bg-gradient-to-r from-emerald-500/25 to-cyan-500/20 hover:from-emerald-500/35 hover:to-cyan-500/30 border-emerald-400/50 text-emerald-100',
    tabActiveClass:
      'bg-gradient-to-r from-emerald-500/25 to-cyan-500/20 border-emerald-400/65 text-emerald-100 shadow-[0_0_20px_-6px_rgba(16,185,129,0.55)]',
    glowShadow: '0 0 24px -6px rgba(16, 185, 129, 0.45)',
  },
  billing: {
    id: 'billing',
    code: 'CRM-BILL',
    gradientFrom: '#0EA5E9',
    gradientTo: '#6366F1',
    accentHex: '#38BDF8',
    cardBorderClass: 'border-sky-500/40 hover:border-sky-400/70',
    topAccentBarClass: 'from-sky-400 via-blue-500 to-indigo-400',
    titleAccentClass: 'text-sky-300',
    actionButtonClass:
      'bg-gradient-to-r from-sky-500/25 to-indigo-500/20 hover:from-sky-500/35 hover:to-indigo-500/30 border-sky-400/50 text-sky-100',
    tabActiveClass:
      'bg-gradient-to-r from-sky-500/25 to-indigo-500/20 border-sky-400/65 text-sky-100 shadow-[0_0_20px_-6px_rgba(14,165,233,0.55)]',
    glowShadow: '0 0 24px -6px rgba(14, 165, 233, 0.45)',
  },
  auditor: {
    id: 'auditor',
    code: 'OTDR-5500',
    gradientFrom: '#06B6D4',
    gradientTo: '#3B82F6',
    accentHex: '#22D3EE',
    cardBorderClass: 'border-cyan-500/40 hover:border-cyan-400/70',
    topAccentBarClass: 'from-cyan-400 via-sky-400 to-blue-500',
    titleAccentClass: 'text-cyan-300',
    actionButtonClass:
      'bg-gradient-to-r from-cyan-500/25 to-blue-500/20 hover:from-cyan-500/35 hover:to-blue-500/30 border-cyan-400/50 text-cyan-100',
    tabActiveClass:
      'bg-gradient-to-r from-cyan-500/25 to-blue-500/20 border-cyan-400/65 text-cyan-100 shadow-[0_0_20px_-6px_rgba(6,182,212,0.55)]',
    glowShadow: '0 0 24px -6px rgba(6, 182, 212, 0.45)',
  },
  complaints: {
    id: 'complaints',
    code: 'DISPATCH',
    gradientFrom: '#F59E0B',
    gradientTo: '#F43F5E',
    accentHex: '#FBBF24',
    cardBorderClass: 'border-amber-500/40 hover:border-amber-400/70',
    topAccentBarClass: 'from-amber-400 via-orange-400 to-rose-400',
    titleAccentClass: 'text-amber-300',
    actionButtonClass:
      'bg-gradient-to-r from-amber-500/25 to-rose-500/20 hover:from-amber-500/35 hover:to-rose-500/30 border-amber-400/50 text-amber-100',
    tabActiveClass:
      'bg-gradient-to-r from-amber-500/25 to-rose-500/20 border-amber-400/65 text-amber-100 shadow-[0_0_20px_-6px_rgba(245,158,11,0.55)]',
    glowShadow: '0 0 24px -6px rgba(245, 158, 11, 0.45)',
  },
  sfp: {
    id: 'sfp',
    code: 'DOM-OPTIC',
    gradientFrom: '#14B8A6',
    gradientTo: '#10B981',
    accentHex: '#2DD4BF',
    cardBorderClass: 'border-teal-500/40 hover:border-teal-400/70',
    topAccentBarClass: 'from-teal-400 via-emerald-400 to-cyan-400',
    titleAccentClass: 'text-teal-300',
    actionButtonClass:
      'bg-gradient-to-r from-teal-500/25 to-emerald-500/20 hover:from-teal-500/35 hover:to-emerald-500/30 border-teal-400/50 text-teal-100',
    tabActiveClass:
      'bg-gradient-to-r from-teal-500/25 to-emerald-500/20 border-teal-400/65 text-teal-100 shadow-[0_0_20px_-6px_rgba(20,184,166,0.55)]',
    glowShadow: '0 0 24px -6px rgba(20, 184, 166, 0.45)',
  },
  other: {
    id: 'other',
    code: 'NET-SUITE',
    gradientFrom: '#6366F1',
    gradientTo: '#A855F7',
    accentHex: '#818CF8',
    cardBorderClass: 'border-indigo-500/40 hover:border-indigo-400/70',
    topAccentBarClass: 'from-indigo-400 via-violet-400 to-purple-400',
    titleAccentClass: 'text-indigo-300',
    actionButtonClass:
      'bg-gradient-to-r from-indigo-500/25 to-violet-500/20 hover:from-indigo-500/35 hover:to-violet-500/30 border-indigo-400/50 text-indigo-100',
    tabActiveClass:
      'bg-gradient-to-r from-indigo-500/25 to-violet-500/20 border-indigo-400/65 text-indigo-100 shadow-[0_0_20px_-6px_rgba(99,102,241,0.55)]',
    glowShadow: '0 0 24px -6px rgba(99, 102, 241, 0.45)',
  },
  split: {
    id: 'split',
    code: 'DUAL-SYNC',
    gradientFrom: '#8B5CF6',
    gradientTo: '#06B6D4',
    accentHex: '#A78BFA',
    cardBorderClass: 'border-violet-500/40 hover:border-violet-400/70',
    topAccentBarClass: 'from-violet-400 via-fuchsia-400 to-cyan-400',
    titleAccentClass: 'text-violet-300',
    actionButtonClass:
      'bg-gradient-to-r from-violet-500/25 to-cyan-500/20 hover:from-violet-500/35 hover:to-cyan-500/30 border-violet-400/50 text-violet-100',
    tabActiveClass:
      'bg-gradient-to-r from-violet-500/25 to-cyan-500/20 border-violet-400/65 text-violet-100 shadow-[0_0_20px_-6px_rgba(139,92,246,0.55)]',
    glowShadow: '0 0 24px -6px rgba(139, 92, 246, 0.45)',
  },
};

interface PortalBrandLogoProps {
  portal: PortalSectionKey;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-5 h-5',
  sm: 'w-7 h-7',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

export const PortalBrandLogo: React.FC<PortalBrandLogoProps> = ({
  portal,
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const theme = PORTAL_BRAND_THEMES[portal];
  const gradId = `portal-grad-${portal}-${uid}`;
  const innerGradId = `portal-inner-${portal}-${uid}`;

  return (
    <svg
      viewBox="0 0 40 40"
      aria-hidden="true"
      className={`${SIZE_MAP[size]} shrink-0 ${className}`}
      fill="none"
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.gradientFrom} />
          <stop offset="100%" stopColor={theme.gradientTo} />
        </linearGradient>
        <linearGradient id={innerGradId} x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.gradientFrom} stopOpacity="0.22" />
          <stop offset="100%" stopColor={theme.gradientTo} stopOpacity="0.08" />
        </linearGradient>
      </defs>

      {/* Digital Rounded Hex-Chip Background */}
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="10"
        fill="#070E20"
        stroke={`url(#${gradId})`}
        strokeWidth="1.6"
      />
      <rect x="4.5" y="4.5" width="31" height="31" rx="8" fill={`url(#${innerGradId})`} />

      {/* Micro Circuit Corner Accents */}
      <circle cx="8" cy="8" r="1.1" fill={theme.accentHex} fillOpacity="0.8" />
      <circle cx="32" cy="32" r="1.1" fill={theme.gradientTo} fillOpacity="0.8" />

      {/* Bespoke Portal Emblem */}
      {portal === 'olt' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="10" y="11" width="20" height="7.5" rx="2" fill="#0B192E" />
          <rect x="10" y="21.5" width="20" height="7.5" rx="2" fill="#0B192E" />
          <circle cx="14" cy="14.75" r="1.2" fill="#34D399" stroke="none" />
          <circle cx="18" cy="14.75" r="1.2" fill="#22D3EE" stroke="none" />
          <path d="M22 14.75h4.5" />
          <circle cx="14" cy="25.25" r="1.2" fill="#34D399" stroke="none" />
          <circle cx="18" cy="25.25" r="1.2" fill="#34D399" stroke="none" />
          <path d="M22 25.25h4.5" />
        </g>
      )}

      {portal === 'billing' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 10.5h16a1.5 1.5 0 0 1 1.5 1.5v16.5l-2.8-1.8-2.7 1.8-2.7-1.8-2.7 1.8-2.7-1.8-2.8 1.8V12a1.5 1.5 0 0 1 1.5-1.5Z" fill="#0B1730" />
          <path d="M15.5 16h9M15.5 20h6.5" />
          <circle cx="25.5" cy="20" r="1.5" fill="#38BDF8" stroke="none" />
        </g>
      )}

      {portal === 'auditor' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 22.5h4.2l2.6-6.5 3.6 9.5 3.4-11 2.7 8h6.5" />
          <circle cx="20" cy="11" r="1.6" fill="#22D3EE" stroke="none" />
          <path d="M14.5 11h11" strokeOpacity="0.45" strokeWidth="1.2" />
        </g>
      )}

      {portal === 'complaints' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M20 9.5 30 27.5a1.2 1.2 0 0 1-1.05 1.8H11.05A1.2 1.2 0 0 1 10 27.5L20 9.5Z"
            fill="#1B1312"
          />
          <path d="M20 16.5v5.2" stroke="#FBBF24" strokeWidth="2.1" />
          <circle cx="20" cy="25.2" r="1.35" fill="#FB7185" stroke="none" />
        </g>
      )}

      {portal === 'sfp' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9.5" y="13.5" width="15" height="13" rx="2" fill="#091D24" />
          <path d="M24.5 16.5h5v7h-5" />
          <path d="M13.5 17.5h6M13.5 22.5h6" stroke="#2DD4BF" />
          <circle cx="28.5" cy="20" r="1.4" fill="#34D399" stroke="none" />
        </g>
      )}

      {portal === 'other' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="20" cy="12" r="3" fill="#131636" />
          <circle cx="12.5" cy="26" r="3" fill="#131636" />
          <circle cx="27.5" cy="26" r="3" fill="#131636" />
          <path d="M18.4 14.6 14 23.4M21.6 14.6l4.4 8.8M15.5 26h9" />
        </g>
      )}

      {portal === 'split' && (
        <g stroke={`url(#${gradId})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9.5" y="11" width="9" height="18" rx="2" fill="#141333" />
          <rect x="21.5" y="11" width="9" height="18" rx="2" fill="#0B1E30" />
          <path d="M14 16v8M26 16v8" strokeOpacity="0.8" />
        </g>
      )}
    </svg>
  );
};

export interface ErpModuleTheme {
  accentHex: string;
  gradientClass: string;
  iconBgClass: string;
  iconTextClass: string;
  borderClass: string;
  badgeTextClass: string;
  glowRgba: string;
  code: string;
}

export const ERP_MODULE_THEMES: Record<NavTab, ErpModuleTheme> = {
  overview: {
    accentHex: '#34D399',
    gradientClass: 'from-emerald-400 via-teal-400 to-cyan-400',
    iconBgClass: 'bg-gradient-to-br from-emerald-500/25 to-cyan-500/20',
    iconTextClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/50',
    badgeTextClass: 'text-emerald-300',
    glowRgba: 'rgba(16, 185, 129, 0.45)',
    code: 'OLT-HUD',
  },
  customers: {
    accentHex: '#38BDF8',
    gradientClass: 'from-sky-400 via-blue-400 to-indigo-400',
    iconBgClass: 'bg-gradient-to-br from-sky-500/25 to-indigo-500/20',
    iconTextClass: 'text-sky-300',
    borderClass: 'border-sky-400/50',
    badgeTextClass: 'text-sky-300',
    glowRgba: 'rgba(56, 189, 248, 0.45)',
    code: 'BILL-CRM',
  },
  'cable-auditor': {
    accentHex: '#22D3EE',
    gradientClass: 'from-cyan-400 via-sky-400 to-blue-500',
    iconBgClass: 'bg-gradient-to-br from-cyan-500/25 to-blue-500/20',
    iconTextClass: 'text-cyan-300',
    borderClass: 'border-cyan-400/50',
    badgeTextClass: 'text-cyan-300',
    glowRgba: 'rgba(34, 211, 238, 0.45)',
    code: 'OTDR-LAB',
  },
  'field-staff': {
    accentHex: '#FBBF24',
    gradientClass: 'from-amber-400 via-orange-400 to-rose-400',
    iconBgClass: 'bg-gradient-to-br from-amber-500/25 to-orange-500/20',
    iconTextClass: 'text-amber-300',
    borderClass: 'border-amber-400/50',
    badgeTextClass: 'text-amber-300',
    glowRgba: 'rgba(245, 158, 11, 0.45)',
    code: 'DISPATCH',
  },
  'sfp-telemetry': {
    accentHex: '#2DD4BF',
    gradientClass: 'from-teal-400 via-emerald-400 to-cyan-400',
    iconBgClass: 'bg-gradient-to-br from-teal-500/25 to-emerald-500/20',
    iconTextClass: 'text-teal-300',
    borderClass: 'border-teal-400/50',
    badgeTextClass: 'text-teal-300',
    glowRgba: 'rgba(20, 184, 166, 0.45)',
    code: 'SFP-DOM',
  },
  bandwidth: {
    accentHex: '#60A5FA',
    gradientClass: 'from-blue-400 via-cyan-400 to-teal-400',
    iconBgClass: 'bg-gradient-to-br from-blue-500/25 to-cyan-500/20',
    iconTextClass: 'text-blue-300',
    borderClass: 'border-blue-400/50',
    badgeTextClass: 'text-blue-300',
    glowRgba: 'rgba(59, 130, 246, 0.45)',
    code: 'TRAFFIC',
  },
  onu: {
    accentHex: '#4ADE80',
    gradientClass: 'from-green-400 via-emerald-400 to-teal-400',
    iconBgClass: 'bg-gradient-to-br from-green-500/25 to-emerald-500/20',
    iconTextClass: 'text-green-300',
    borderClass: 'border-green-400/50',
    badgeTextClass: 'text-green-300',
    glowRgba: 'rgba(74, 222, 128, 0.45)',
    code: 'ONU-GRID',
  },
  deployment: {
    accentHex: '#A78BFA',
    gradientClass: 'from-violet-400 via-purple-400 to-indigo-400',
    iconBgClass: 'bg-gradient-to-br from-violet-500/25 to-indigo-500/20',
    iconTextClass: 'text-violet-300',
    borderClass: 'border-violet-400/50',
    badgeTextClass: 'text-violet-300',
    glowRgba: 'rgba(139, 92, 246, 0.45)',
    code: 'TOPOLOGY',
  },
  'mac-matching': {
    accentHex: '#F472B6',
    gradientClass: 'from-pink-400 via-rose-400 to-amber-400',
    iconBgClass: 'bg-gradient-to-br from-pink-500/25 to-rose-500/20',
    iconTextClass: 'text-pink-300',
    borderClass: 'border-pink-400/50',
    badgeTextClass: 'text-pink-300',
    glowRgba: 'rgba(244, 114, 182, 0.45)',
    code: 'MAC-SYNC',
  },
  'home-systems': {
    accentHex: '#38BDF8',
    gradientClass: 'from-cyan-400 via-blue-400 to-violet-400',
    iconBgClass: 'bg-gradient-to-br from-cyan-500/25 to-indigo-500/20',
    iconTextClass: 'text-cyan-300',
    borderClass: 'border-cyan-400/50',
    badgeTextClass: 'text-cyan-300',
    glowRgba: 'rgba(56, 189, 248, 0.42)',
    code: 'GATEWAY',
  },
  configuration: {
    accentHex: '#818CF8',
    gradientClass: 'from-indigo-400 via-blue-400 to-sky-400',
    iconBgClass: 'bg-gradient-to-br from-indigo-500/25 to-sky-500/20',
    iconTextClass: 'text-indigo-300',
    borderClass: 'border-indigo-400/50',
    badgeTextClass: 'text-indigo-300',
    glowRgba: 'rgba(129, 140, 248, 0.42)',
    code: 'CONFIG',
  },
  statistics: {
    accentHex: '#22D3EE',
    gradientClass: 'from-teal-400 via-sky-400 to-blue-400',
    iconBgClass: 'bg-gradient-to-br from-teal-500/25 to-sky-500/20',
    iconTextClass: 'text-teal-300',
    borderClass: 'border-teal-400/50',
    badgeTextClass: 'text-teal-300',
    glowRgba: 'rgba(45, 212, 191, 0.42)',
    code: 'REPORTS',
  },
  maintenance: {
    accentHex: '#FB923C',
    gradientClass: 'from-orange-400 via-amber-400 to-yellow-400',
    iconBgClass: 'bg-gradient-to-br from-orange-500/25 to-amber-500/20',
    iconTextClass: 'text-orange-300',
    borderClass: 'border-orange-400/50',
    badgeTextClass: 'text-orange-300',
    glowRgba: 'rgba(251, 146, 60, 0.42)',
    code: 'SYS-OPS',
  },
  'ai-intelligence': {
    accentHex: '#C084FC',
    gradientClass: 'from-purple-400 via-fuchsia-400 to-cyan-400',
    iconBgClass: 'bg-gradient-to-br from-purple-500/25 to-fuchsia-500/20',
    iconTextClass: 'text-purple-300',
    borderClass: 'border-purple-400/50',
    badgeTextClass: 'text-purple-300',
    glowRgba: 'rgba(192, 132, 252, 0.45)',
    code: 'AI-DIAG',
  },
  'my-dashboard': {
    accentHex: '#34D399',
    gradientClass: 'from-emerald-400 via-green-400 to-sky-400',
    iconBgClass: 'bg-gradient-to-br from-emerald-500/25 to-sky-500/20',
    iconTextClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/50',
    badgeTextClass: 'text-emerald-300',
    glowRgba: 'rgba(52, 211, 153, 0.42)',
    code: 'MY-DESK',
  },
  'live-olt': {
    accentHex: '#38BDF8',
    gradientClass: 'from-cyan-400 via-sky-400 to-indigo-400',
    iconBgClass: 'bg-gradient-to-br from-cyan-500/25 to-indigo-500/20',
    iconTextClass: 'text-cyan-300',
    borderClass: 'border-cyan-400/55',
    badgeTextClass: 'text-cyan-300',
    glowRgba: 'rgba(34, 211, 238, 0.48)',
    code: 'PORTALS',
  },
  'power-loss-portal': {
    accentHex: '#FB7185',
    gradientClass: 'from-rose-400 via-amber-400 to-emerald-400',
    iconBgClass: 'bg-gradient-to-br from-rose-500/25 to-amber-500/20',
    iconTextClass: 'text-rose-300',
    borderClass: 'border-rose-400/55',
    badgeTextClass: 'text-rose-300',
    glowRgba: 'rgba(244, 63, 94, 0.45)',
    code: 'LOSS ≤-23',
  },
};

export function getPortalForNavTab(tab: NavTab): PortalSectionKey | null {
  if (tab === 'overview') return 'olt';
  if (tab === 'customers') return 'billing';
  if (tab === 'cable-auditor' || tab === 'power-loss-portal') return 'auditor';
  if (tab === 'field-staff') return 'complaints';
  if (tab === 'sfp-telemetry') return 'sfp';
  if (tab === 'live-olt') return 'split';
  return null;
}
