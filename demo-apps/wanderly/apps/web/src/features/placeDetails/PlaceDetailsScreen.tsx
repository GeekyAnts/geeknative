import { qaId } from '#/core/qaId'
import { HeroPhoto } from '#/core/designsystem/HeroPhoto'
import { Page } from '#/core/designsystem/Page'
import { PrimaryButton } from '#/core/designsystem/PrimaryButton'
import { SaveButton } from '#/core/designsystem/SaveButton'
import { ErrorState } from '#/core/designsystem/ErrorState'
import { kindLabel } from '#/features/catalog/labels'
import { strings } from '#/generated/strings'
import { usePlaceDetailsViewModel } from './usePlaceDetailsViewModel'

export function PlaceDetailsScreen() {
  const viewModel = usePlaceDetailsViewModel()

  if (viewModel.notFound) {
    return (
      <Page width="full">
        <ErrorState testId="place.error" title={strings.placeErrorTitle} body={strings.placeErrorBody} />
      </Page>
    )
  }

  const place = viewModel.place
  if (!place) return <Page width="full" />

  const photos = viewModel.gallery

  return (
    <Page width="full">
      <HeroPhoto
        testId="place.hero"
        imageUrl={place.imageUrl}
        imageUrls={photos}
        fallbackUrl={viewModel.fallbackImageUrl}
        name={place.name}
        heightClassName="h-place-hero"
      >
        <p className="text-label text-on-overlay">{kindLabel(place.kind)}</p>
        <h1 className="text-display text-on-overlay">{place.name}</h1>
      </HeroPhoto>

      <dl className="grid grid-cols-2 gap-md lg:grid-cols-4">
        <Fact
          label={strings.placeRatingLabel}
          value={strings.placeRating({ rating: String(place.rating), count: String(place.reviewCount) })}
          accent
        />
        <Fact label={strings.placeLocation} value={place.location} />
        <Fact label={strings.placeHours} value={place.openingHours} />
        {place.durationMinutes > 0 ? (
          <Fact
            label={strings.placeDurationLabel}
            value={strings.placeDuration({ minutes: String(place.durationMinutes) })}
          />
        ) : null}
        {place.kind === 'hotel' && place.pricePerNight !== undefined && viewModel.destination ? (
          <Fact
            label={strings.placePriceLabel}
            value={strings.placePricePerNight({
              symbol: viewModel.destination.currencySymbol,
              amount: String(place.pricePerNight),
            })}
          />
        ) : null}
      </dl>

      <p className="text-body">{place.description}</p>

      <div className="flex items-center gap-md">
        <SaveButton
          saved={viewModel.saved}
          saveLabel={strings.placeSave}
          unsaveLabel={strings.placeUnsave}
          onToggle={() => void viewModel.toggleSave()}
          testId="place.save"
        />
        <PrimaryButton data-testid="place.addToTrip" className="min-w-0 flex-1" onClick={viewModel.openAddToTrip}>
          {strings.placeAddToTrip}
        </PrimaryButton>
      </div>

      {viewModel.added ? (
        <p role="status" className="rounded-lg bg-surface-variant p-md text-body">
          {strings.placeAdded}
        </p>
      ) : null}

      <dialog
        ref={viewModel.dialogRef}
        className="m-auto w-full max-w-md rounded-xl bg-surface p-lg text-on-surface shadow-high"
      >
        <h2 className="text-title">{strings.placeAddToTripTitle}</h2>
        {viewModel.matchingTrips.length === 0 ? (
          <div className="mt-md flex flex-col gap-md">
            <p className="text-body">{strings.placeAddToTripEmpty}</p>
            <PrimaryButton data-testid="place.startTrip" onClick={viewModel.startTrip}>
              {strings.placeStartTrip}
            </PrimaryButton>
          </div>
        ) : (
          <ul className="mt-md flex flex-col gap-sm">
            {viewModel.matchingTrips.map((trip) => (
              <li key={trip.id}>
                <button
                  type="button"
                  data-testid={qaId('place.trip', trip.id)}
                  className="min-h-touch-target w-full rounded-lg bg-surface-variant px-md text-left text-body focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={() => void viewModel.addToTrip(trip.id)}
                >
                  {trip.title}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form method="dialog" className="mt-lg">
          <button type="submit" className="min-h-touch-target text-label text-on-surface-variant">
            {strings.commonClose}
          </button>
        </form>
      </dialog>
    </Page>
  )
}

function Fact({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-surface p-md shadow-low">
      <dt className="text-caption text-on-surface-variant">{label}</dt>
      <dd className={`mt-xs text-body ${accent ? 'text-accent' : ''}`}>{value}</dd>
    </div>
  )
}
