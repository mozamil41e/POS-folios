import { useRef, useState } from 'react';
import { ImageIcon, ImagePlus, Trash2 } from 'lucide-react';
import { prepareProductImage } from '../../images';
import { useInventoryWords } from './messages';
import type { ProductImageChange } from './types';

interface ProductImagePickerProps {
  /** The stored picture's link; null when the product has none (or is new). */
  current: string | null;
  /** What the form will send after the save: a new picture, null to remove, undefined for no change. */
  change: ProductImageChange | undefined;
  onChange: (change: ProductImageChange | undefined) => void;
}

const buttonClass = 'inline-flex items-center gap-2 min-h-10 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50';

/**
 * The product's picture in its form (owner, 2026-12-12): the browser crops
 * and shrinks the file at once, and the form sends it after the product is
 * saved; nothing is sent when the form is cancelled.
 */
export function ProductImagePicker({ current, change, onChange }: ProductImagePickerProps) {
  const t = useInventoryWords();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = typeof change === 'string' ? change : change === null ? null : current;

  const pick = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareProductImage(file);
      if (prepared.ok) onChange(prepared.dataUrl);
      else setError(prepared.reason === 'TOO_LARGE' ? t.pictureTooLarge : t.pictureNotImage);
    } finally {
      setBusy(false);
      // The same file can be picked again.
      if (input.current) input.current.value = '';
    }
  };

  // A picture picked here goes back to the stored one; a stored one is marked for removal.
  const remove = () => onChange(typeof change === 'string' && current === null ? undefined : null);

  return (
    <div className="flex items-start gap-3">
      <div className="w-20 h-20 shrink-0 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-center overflow-hidden">
        {shown ? (
          <img src={shown} alt={t.picture} className="w-full h-full object-cover" />
        ) : (
          <ImageIcon className="w-6 h-6 text-slate-300 dark:text-slate-600" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t.picture}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{change === null ? t.pictureRemoved : t.pictureHint}</p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label={shown ? t.changePicture : t.pickPicture}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className={`${buttonClass} border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 active:bg-emerald-100`}
          >
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
            {busy ? t.preparingPicture : shown ? t.changePicture : t.pickPicture}
          </button>
          {shown && (
            <button
              type="button"
              disabled={busy}
              onClick={remove}
              className={`${buttonClass} border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 active:bg-red-100`}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              {t.removePicture}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
