import React from 'react';
import {
  Activity,
  BarChart3,
  Cable,
  ExternalLink,
  Gauge,
  GitCompareArrows,
  LayoutGrid,
  Network,
  Radio,
  Server,
  Settings,
  ShieldAlert,
  Sliders,
  Sparkles,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { NavTab } from '../types/olt';

export interface ErpNavItem {
  id: NavTab;
  labelEn: string;
  labelBn: string;
  shortEn: string;
  shortBn: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const ERP_NAV_ITEMS: ErpNavItem[] = [
  {
    id: 'my-dashboard',
    labelEn: 'My Dashboard',
    labelBn: 'আমার ড্যাশবোর্ড',
    shortEn: 'My Work',
    shortBn: 'আমার কাজ',
    icon: UserCheck,
  },
  {
    id: 'overview',
    labelEn: 'Overview',
    labelBn: 'ড্যাশবোর্ড',
    shortEn: 'Overview',
    shortBn: 'ওভারভিউ',
    icon: LayoutGrid,
  },
  {
    id: 'bandwidth',
    labelEn: 'Bandwidth',
    labelBn: 'ব্যান্ডউইথ',
    shortEn: 'Bandwidth',
    shortBn: 'ব্যান্ডউইথ',
    icon: Gauge,
  },
  {
    id: 'sfp-telemetry',
    labelEn: 'SFP Display',
    labelBn: 'SFP ডিসপ্লে',
    shortEn: 'SFP Display',
    shortBn: 'SFP ডিসপ্লে',
    icon: Activity,
  },
  {
    id: 'customers',
    labelEn: 'Customers',
    labelBn: 'গ্রাহক CRM',
    shortEn: 'Customers',
    shortBn: 'গ্রাহক CRM',
    icon: Users,
  },
  {
    id: 'field-staff',
    labelEn: 'Field Staff',
    labelBn: 'স্টাফ ও ফিল্ড',
    shortEn: 'Field Staff',
    shortBn: 'ফিল্ড স্টাফ',
    icon: Wrench,
  },
  {
    id: 'mac-matching',
    labelEn: 'Mac Matching',
    labelBn: 'ম্যাক ম্যাচিং',
    shortEn: 'MAC Match',
    shortBn: 'ম্যাক ম্যাচিং',
    icon: GitCompareArrows,
  },
  {
    id: 'home-systems',
    labelEn: 'Home Systems',
    labelBn: 'হোম সিস্টেমস',
    shortEn: 'Home Sys',
    shortBn: 'হোম সিস্টেম',
    icon: Server,
  },
  {
    id: 'deployment',
    labelEn: 'Deployment',
    labelBn: 'ডিপ্লয়মেন্ট',
    shortEn: 'Deploy',
    shortBn: 'ডিপ্লয়মেন্ট',
    icon: Network,
  },
  {
    id: 'cable-auditor',
    labelEn: 'Cable Auditor',
    labelBn: 'ক্যাবল অডিটর',
    shortEn: 'OTDR Audit',
    shortBn: 'OTDR অডিট',
    icon: Cable,
  },
  {
    id: 'power-loss-portal',
    labelEn: 'Loss & Sync Portal',
    labelBn: 'পাওয়ার লস পোর্টাল',
    shortEn: 'Loss Sync',
    shortBn: 'লস পোর্টাল',
    icon: ShieldAlert,
  },
  {
    id: 'onu',
    labelEn: 'ONU',
    labelBn: 'ওএনইউ',
    shortEn: 'ONU',
    shortBn: 'ওএনইউ',
    icon: Radio,
  },
  {
    id: 'configuration',
    labelEn: 'Configuration',
    labelBn: 'কনফিগারেশন',
    shortEn: 'Config',
    shortBn: 'কনফিগ',
    icon: Sliders,
  },
  {
    id: 'statistics',
    labelEn: 'Statistics',
    labelBn: 'রিপোর্ট ও হিসাব',
    shortEn: 'Statistics',
    shortBn: 'রিপোর্ট',
    icon: BarChart3,
  },
  {
    id: 'maintenance',
    labelEn: 'Maintenance',
    labelBn: 'ব্যাকআপ ও সিস্টেম',
    shortEn: 'Maintenance',
    shortBn: 'ব্যাকআপ',
    icon: Settings,
  },
  {
    id: 'ai-intelligence',
    labelEn: 'AI Intelligence',
    labelBn: 'এআই ইন্টেলিজেন্স',
    shortEn: 'AI Ops',
    shortBn: 'এআই টুলস',
    icon: Sparkles,
  },
  {
    id: 'live-olt',
    labelEn: 'Portals Hub',
    labelBn: 'সকল পোর্টাল (Sync)',
    shortEn: 'Portals',
    shortBn: 'পোর্টাল',
    icon: ExternalLink,
  },
];

export function getErpNavLabel(tab: NavTab, lang: 'en' | 'bn'): string {
  const item = ERP_NAV_ITEMS.find((i) => i.id === tab);
  if (!item) return tab;
  return lang === 'bn' ? item.labelBn : item.labelEn;
}
