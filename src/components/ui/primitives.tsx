import React from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils.ts';

export type AccentTone = 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'teal' | 'spectrum';

const TOP_ACCENTS: Record<AccentTone, string> = {
  blue: 'bg-gradient-to-r from-[#0F2557] via-[#1D4ED8] to-[#38BDF8]',
  emerald: 'bg-gradient-to-r from-[#065F46] via-[#10B981] to-[#34D399]',
  amber: 'bg-gradient-to-r from-[#B45309] via-[#F59E0B] to-[#FBBF24]',
  rose: 'bg-gradient-to-r from-[#9F1239] via-[#E11D48] to-[#FB7185]',
  indigo: 'bg-gradient-to-r from-[#312E81] via-[#4F46E5] to-[#818CF8]',
  teal: 'bg-gradient-to-r from-[#115E59] via-[#0D9488] to-[#2DD4BF]',
  spectrum: 'spectrum-bar',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'emerald' | 'amber';
  size?: 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'md', ...props }, ref) => {
    const variants: Record<string, string> = {
      default:
        'bg-gradient-to-r from-[#0F2557] via-[#1E3A8A] to-[#2563EB] text-white hover:from-[#16347A] hover:to-[#1D4ED8] border border-blue-900/40 shadow-sm',
      emerald:
        'bg-gradient-to-r from-emerald-700 to-teal-600 text-white hover:from-emerald-800 hover:to-teal-700 border border-emerald-800/30 shadow-sm',
      amber:
        'bg-gradient-to-r from-amber-600 to-orange-500 text-white hover:from-amber-700 hover:to-orange-600 border border-amber-700/30 shadow-sm',
      secondary:
        'bg-indigo-50 text-indigo-950 hover:bg-indigo-100 border border-indigo-200/80',
      outline:
        'bg-white text-slate-700 hover:bg-blue-50/60 hover:text-blue-950 hover:border-blue-300 border border-slate-200 shadow-2xs',
      ghost:
        'bg-transparent text-slate-700 hover:bg-blue-50/70 hover:text-blue-900 border border-transparent',
      destructive:
        'bg-gradient-to-r from-rose-600 to-red-600 text-white hover:from-rose-700 hover:to-red-700 border border-red-700 shadow-sm',
    };
    const sizes: Record<string, string> = {
      sm: 'h-8 px-3 text-xs',
      md: 'h-9 px-4 text-sm',
      lg: 'h-10 px-5 text-sm',
    };
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export function Card({
  className,
  accent,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { accent?: AccentTone }) {
  return (
    <div
      className={cn(
        'bg-white border border-slate-200/90 rounded-xl text-slate-900 shadow-[0_1px_4px_rgba(15,37,87,0.05)] overflow-hidden',
        className
      )}
      {...props}
    >
      {accent && <div className={cn('h-1 w-full', TOP_ACCENTS[accent])} />}
      {children}
    </div>
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50/60 via-white to-blue-50/25',
        className
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn('font-display text-sm font-bold text-slate-900 tracking-tight', className)}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...props} />;
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[84px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-500',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-500',
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = 'Select';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('block text-xs font-semibold text-slate-700 mb-1.5', className)}
      {...props}
    />
  );
}

export function StatusText({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  let color = 'text-indigo-700';
  if (
    s.includes('active') ||
    s.includes('verified') ||
    s.includes('paid') ||
    s.includes('completed') ||
    s.includes('resolved') ||
    s.includes('approved') ||
    s.includes('converted') ||
    s.includes('claimed')
  ) {
    color = 'text-emerald-700';
  } else if (
    s.includes('pending') ||
    s.includes('review') ||
    s.includes('progress') ||
    s.includes('submitted') ||
    s.includes('follow') ||
    s.includes('draft') ||
    s.includes('waiting') ||
    s.includes('medium')
  ) {
    color = 'text-amber-700';
  } else if (
    s.includes('reject') ||
    s.includes('suspend') ||
    s.includes('overdue') ||
    s.includes('lost') ||
    s.includes('written') ||
    s.includes('suit') ||
    s.includes('critical') ||
    s.includes('high') ||
    s.includes('reopen') ||
    s.includes('reversed')
  ) {
    color = 'text-rose-700';
  }
  return <span className={cn('text-xs font-semibold whitespace-nowrap', color)}>{status}</span>;
}

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cn(
          'w-full bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden my-auto',
          maxWidth
        )}
      >
        <div className="h-1 w-full spectrum-bar" />
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-blue-50/50 via-white to-emerald-50/40">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn('w-full border-collapse text-left text-sm', className)}>{children}</table>
    </div>
  );
}

export function Th({ children, className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'px-4 py-3 text-xs font-bold text-slate-600 border-b border-slate-200 bg-gradient-to-r from-slate-50 via-blue-50/35 to-indigo-50/25 whitespace-nowrap',
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn(
        'px-4 py-3 text-sm text-slate-700 border-b border-slate-100 transition-colors',
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}
