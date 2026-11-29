import { describe, expect, it } from 'vitest'
import type { Item } from '../../types'
import { formatPropertyPrice, getPropertyDetails } from '../propertyListings'

const item = (property: unknown): Item => ({
  id: 'listing-1', businessId: 'business-1', categoryId: 'apartments', price: 0,
  isAvailable: true, isFeatured: false, sortOrder: 0,
  translations: { en: { name: 'Apartment', description: '' }, property: property as Item['translations']['property'] },
})

describe('property listing data', () => {
  it('normalizes structured apartment details and limits image galleries', () => {
    const details = getPropertyDetails(item({
      transaction: 'rent', propertyType: 'Apartment', bedrooms: 2, bathrooms: 1, areaSqm: 96,
      furnished: 'semi-furnished', neighborhood: 'Bole', amenities: ['Balcony', 'Lift'],
      gallery: ['https://images.example.com/one.webp', 'javascript:alert(1)'],
      videoUrl: 'https://media.example.com/tour.mp4',
    }))
    expect(details).toMatchObject({ transaction: 'rent', propertyType: 'Apartment', bedrooms: 2, bathrooms: 1, areaSqm: 96, furnished: 'semi-furnished', neighborhood: 'Bole' })
    expect(details.amenities).toEqual(['Balcony', 'Lift'])
    expect(details.gallery).toEqual(['https://images.example.com/one.webp'])
    expect(details.videoUrl).toBe('https://media.example.com/tour.mp4')
    expect(getPropertyDetails(item({ transaction: 'sale', videoUrl: 'https://user:pass@media.example.com/tour.mp4' })).videoUrl).toBeUndefined()
  })

  it('uses the existing list price and avoids inventing missing prices', () => {
    expect(formatPropertyPrice(18000, 'ETB', { transaction: 'rent', rentPeriod: 'month' })).toContain('/ month')
    expect(formatPropertyPrice(0, 'ETB', { transaction: 'sale' })).toBe('Contact for price')
  })
})
