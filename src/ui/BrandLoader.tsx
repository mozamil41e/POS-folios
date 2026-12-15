import markUrl from '../assets/brand/mark.webp';

export interface BrandLoaderProps {
  /** Read out by screen readers ("جاري التحميل..."); not drawn. */
  label: string;
  /** page: the whole screen (opening the app); inline: inside a screen while its code loads. */
  size?: 'page' | 'inline';
}

/**
 * The RahmaPoint loader (owner, 2026-12-15): the mark, with a light passing
 * over it and a soft halo, above a bar sweeping back and forth. index.html
 * draws the same markup before the code has loaded, so nothing jumps when
 * React takes over. The look is in src/index.css (.brand-loader).
 */
export function BrandLoader({ label, size = 'page' }: BrandLoaderProps) {
  return (
    <div role="status" className={`brand-loader brand-loader--${size}`}>
      <div className="brand-loader__mark" aria-hidden="true">
        <img src={markUrl} alt="" width={96} height={96} />
      </div>
      <div className="brand-loader__bar" aria-hidden="true">
        <span />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
