import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatDate(val: string | Date | null | undefined): string {
  if (!val) return '—';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const BRAND = {
  name: 'MyscoreIndia Credit Solutions',
  tagline: 'Credit Advisory | Analysis | Education | Dispute Services',
  secondaryTagline: 'Your Financial Freedom Is Our Mission.',
  logoUrl: '/assets/aistudio/MyscoreIndia_Enquiry_Form_Guide_e35607c8.png',
  address: 'Flat No: 4/5, Raviteja Towers, Chinnabondilipuram, Srikakulam, Andhra Pradesh 532001',
  mobile: '8074806575',
  website: 'https://myscore.ind.in',
};
