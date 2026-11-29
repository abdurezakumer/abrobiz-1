import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PropertyHome from '../PropertyHome'
import { themeFor } from '../../../lib/storefrontTheme'
import type { Business, Category, Item } from '../../../types'

const hours = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => [day, { open: '09:00', close: '17:00', closed: false }])) as Business['openingHours']

const business: Business = {
  id: 'business-1', ownerId: 'owner-1', categoryId: 'real-estate', name: 'Abro Homes', slug: 'abro-homes',
  description: 'Thoughtfully selected city apartments.', aboutContent: '', galleryUrls: [], phone: '+251911234567', email: '',
  address: '', mapsUrl: '', templateSlug: 'property-atelier', languages: ['en'], accentColor: '#D4A853',
  openingHours: hours, social: {}, currency: 'ETB', timezone: 'Africa/Addis_Ababa', isPublished: true,
  isBlocked: false, createdAt: '2026-01-01T00:00:00.000Z',
}

const category: Category = { id: 'apartments', businessId: business.id, name: 'Apartments', icon: 'Building2', sortOrder: 0, isHidden: false }

const listings: Item[] = [
  {
    id: 'bole-apartment', businessId: business.id, categoryId: category.id, price: 18000, isAvailable: true, isFeatured: true, sortOrder: 0,
    translations: { en: { name: 'Bole residence', description: 'Sunlit two-bedroom apartment.' }, property: { transaction: 'rent', propertyType: 'Apartment', bedrooms: 2, bathrooms: 1, areaSqm: 96, neighborhood: 'Bole', rentPeriod: 'month', amenities: ['Balcony', 'Lift'], gallery: ['https://images.example.test/bole.webp'], videoUrl: 'https://media.example.test/tour.mp4' } },
  },
  {
    id: 'old-town-flat', businessId: business.id, categoryId: category.id, price: 0, isAvailable: true, isFeatured: false, sortOrder: 1,
    translations: { en: { name: 'Old Town flat', description: '' }, property: { transaction: 'sale', propertyType: 'Condominium', bedrooms: 1, neighborhood: 'Old Town' } },
  },
]

const labels = { label: 'Real Estate', itemLabel: 'Property', categoryLabel: 'Property Type', icon: 'Building2', slug: 'real-estate' }
const entitlements = { bookings: true, ordering: false, reviews: false, siteActive: true }

describe('real-estate storefront', () => {
  it('shows actual apartment details and opens an inquiry-ready property view', () => {
    render(<PropertyHome business={business} categories={[category]} items={listings} labels={labels} lang="en" theme={themeFor('property-atelier')} entitlements={entitlements} />)

    expect(screen.getByRole('heading', { name: 'Available properties' })).toBeInTheDocument()
    expect(screen.getAllByText(/18,000/)).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'View details for Bole residence' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('heading', { name: 'Bole residence' })).toBeInTheDocument()
    expect(dialog.getByText('96 m²')).toBeInTheDocument()
    expect(dialog.getByLabelText('Bole residence video tour').querySelector('video')).toHaveAttribute('src', 'https://media.example.test/tour.mp4')
    expect(dialog.getByRole('link', { name: /enquire on whatsapp/i })).toHaveAttribute('target', '_blank')
  })

  it('filters properties by transaction and area without showing unavailable listings', () => {
    const hiddenListing: Item = {
      ...listings[1], id: 'hidden-listing', isAvailable: false,
      translations: { en: { name: 'Unavailable property', description: '' }, property: { transaction: 'sale' } },
    }
    render(<PropertyHome business={business} categories={[category]} items={[...listings, hiddenListing]} labels={labels} lang="en" theme={themeFor('property-atelier')} entitlements={entitlements} />)

    fireEvent.click(screen.getByRole('button', { name: 'For sale' }))
    expect(screen.getByRole('button', { name: 'View details for Old Town flat' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View details for Bole residence' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View details for Unavailable property' })).not.toBeInTheDocument()
  })
})
