import type { ReactNode } from 'react'
import { RemoteImage } from './RemoteImage'

/** Full-width magazine hero with a bottom overlay scrim. */
export function HeroPhoto({
  imageUrl,
  imageUrls,
  fallbackUrl,
  name,
  heightClassName,
  testId,
  children,
  corner,
}: {
  imageUrl: string
  /** When more than one URL is set, they page inside the hero. */
  imageUrls?: string[]
  fallbackUrl: string
  name: string
  heightClassName: string
  testId?: string
  children: ReactNode
  corner?: ReactNode
}) {
  const photos = imageUrls && imageUrls.length > 1 ? imageUrls : [imageUrl]
  return (
    <div data-testid={testId} className={`relative overflow-hidden rounded-xl shadow-low ${heightClassName}`}>
      <div className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto">
        {photos.map((url) => (
          <RemoteImage
            key={url}
            src={url}
            fallbackSrc={fallbackUrl}
            alt={name}
            priority={url === photos[0]}
            className="h-full w-full shrink-0 snap-center"
          />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-linear-to-t from-overlay to-transparent p-lg pt-xxl">
        {children}
      </div>
      {corner ? <div className="absolute top-md right-md">{corner}</div> : null}
    </div>
  )
}
