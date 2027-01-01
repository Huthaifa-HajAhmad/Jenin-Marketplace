import { useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@web/lib/cn';

/**
 * An image that fades in once its file has arrived, instead of painting line by line.
 * An image already in the browser cache is complete on first render and shows at once.
 * The state remembers which `src` finished, so a new photo fades in again.
 * If the file fails to load, `fallback` takes its place.
 */
export function FadeInImage({
  className,
  onLoad,
  src,
  fallback = null,
  ...props
}: ComponentProps<'img'> & { fallback?: ReactNode }) {
  const [loadedSrc, setLoadedSrc] = useState<string | undefined>();
  const [failedSrc, setFailedSrc] = useState<string | undefined>();
  if (failedSrc !== undefined && failedSrc === src) return <>{fallback}</>;
  return (
    <img
      ref={(node) => {
        if (node?.complete && node.naturalWidth > 0) setLoadedSrc(src);
      }}
      src={src}
      onLoad={(event) => {
        setLoadedSrc(src);
        onLoad?.(event);
      }}
      onError={() => setFailedSrc(src)}
      className={cn('transition-opacity duration-200 ease-out-strong', loadedSrc === src ? 'opacity-100' : 'opacity-0', className)}
      {...props}
    />
  );
}
