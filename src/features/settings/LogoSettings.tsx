import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { Language } from '../../../shared/types';
import { logoUrl, prepareLogo } from '../../logo';
import { useConfirm } from '../../ui/ConfirmDialog';

interface LogoSettingsProps {
  lang: Language;
  /** settings.logo_updated_at: null when there is no logo. */
  logoVersion: string | null;
  onUpload: (dataUrl: string) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const TEXT = {
  title: { ar: 'شعار المطعم', en: 'Restaurant logo' },
  hint: {
    ar: 'يظهر فوق اسم المطعم في الإيصال وفاتورة A4 وصفحة الفاتورة العامة. الطابعة الحرارية لا تطبع الألوان: الشعار الأسود على خلفية بيضاء أوضح.',
    en: 'Printed above the name on the receipt, the A4 invoice and the public invoice page. Thermal printers print no colour: a black logo on white prints best.',
  },
  none: { ar: 'لا يوجد شعار', en: 'No logo' },
  upload: { ar: 'رفع شعار', en: 'Upload logo' },
  change: { ar: 'تغيير الشعار', en: 'Change logo' },
  remove: { ar: 'حذف الشعار', en: 'Remove logo' },
  confirmRemove: { ar: 'حذف الشعار من الإيصالات والفواتير؟', en: 'Remove the logo from receipts and invoices?' },
  working: { ar: 'جاري الحفظ...', en: 'Saving...' },
  notImage: { ar: 'الملف ليس صورة يمكن قراءتها (PNG أو JPG أو WebP)', en: 'The file is not a readable image (PNG, JPG or WebP)' },
  tooLarge: { ar: 'الصورة كبيرة جداً حتى بعد تصغيرها. جرّب شعاراً أبسط', en: 'The image is too large even after reducing it. Try a simpler logo' },
} as const satisfies Record<string, Record<Language, string>>;

/**
 * The logo in the settings (owner, 2026-11-30): pick a file, the browser
 * reduces it to the receipt's width, the server checks and keeps it.
 */
export function LogoSettings({ lang, logoVersion, onUpload, onRemove, onNotify }: LogoSettingsProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const handleFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const prepared = await prepareLogo(file);
      if (!prepared.ok) {
        onNotify(prepared.reason === 'TOO_LARGE' ? TEXT.tooLarge[lang] : TEXT.notImage[lang], 'error');
        return;
      }
      await onUpload(prepared.dataUrl);
    } finally {
      setBusy(false);
      // The same file can be picked again after a failure.
      if (input.current) input.current.value = '';
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    const confirmed = await confirm({ title: TEXT.confirmRemove[lang], confirmLabel: TEXT.remove[lang], tone: 'danger' });
    if (!confirmed) return;
    setBusy(true);
    try {
      await onRemove();
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    'inline-flex items-center gap-2 min-h-10 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50';

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{TEXT.title[lang]}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mt-1">{TEXT.hint[lang]}</p>
      </div>
      <div className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white flex items-center justify-center p-3">
        {logoVersion ? (
          <img src={logoUrl(logoVersion)} alt={TEXT.title[lang]} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-slate-400">{TEXT.none[lang]}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          aria-label={logoVersion ? TEXT.change[lang] : TEXT.upload[lang]}
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className={`${buttonClass} bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white`}
        >
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
          {busy ? TEXT.working[lang] : logoVersion ? TEXT.change[lang] : TEXT.upload[lang]}
        </button>
        {logoVersion && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRemove()}
            className={`${buttonClass} border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 active:bg-red-100`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            {TEXT.remove[lang]}
          </button>
        )}
      </div>
    </div>
  );
}
