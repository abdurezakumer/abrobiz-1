import type { Item, PropertyListingDetails } from '../types'
import { safeImageUrl } from './safeUrl'

const validFurnishing = new Set<PropertyListingDetails['furnished']>(['furnished', 'semi-furnished', 'unfurnished'])
const validRentPeriods = new Set<PropertyListingDetails['rentPeriod']>(['month', 'week', 'day'])

function safeVideoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1000) return undefined
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined
  } catch { return undefined }
}

export function getPropertyDetails(item: Item): PropertyListingDetails {
  const raw: unknown = item.translations.property
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { transaction: 'sale' }
  const value = raw as Record<string, unknown>
  const number = (candidate: unknown) => typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? candidate : undefined
  const text = (candidate: unknown) => typeof candidate === 'string' && candidate.trim() ? candidate.trim().slice(0, 120) : undefined

  return {
    transaction: value.transaction === 'rent' ? 'rent' : 'sale',
    propertyType: text(value.propertyType),
    bedrooms: number(value.bedrooms),
    bathrooms: number(value.bathrooms),
    areaSqm: number(value.areaSqm),
    floor: text(value.floor),
    furnished: validFurnishing.has(value.furnished as PropertyListingDetails['furnished']) ? value.furnished as PropertyListingDetails['furnished'] : undefined,
    rentPeriod: validRentPeriods.has(value.rentPeriod as PropertyListingDetails['rentPeriod']) ? value.rentPeriod as PropertyListingDetails['rentPeriod'] : 'month',
    neighborhood: text(value.neighborhood),
    amenities: Array.isArray(value.amenities) ? value.amenities.filter((entry): entry is string => typeof entry === 'string').map(entry => entry.trim().slice(0, 60)).filter(Boolean).slice(0, 16) : [],
    gallery: Array.isArray(value.gallery) ? value.gallery.map(safeImageUrl).filter((url): url is string => Boolean(url)).slice(0, 8) : [],
    videoUrl: safeVideoUrl(value.videoUrl),
  }
}

export function formatPropertyPrice(price: number, currency: string, details: PropertyListingDetails): string {
  if (!Number.isFinite(price) || price <= 0) return 'Contact for price'
  let formatted: string
  try {
    formatted = new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(price)
  } catch {
    formatted = `${price.toLocaleString()} ${currency}`
  }
  if (details.transaction === 'sale') return formatted
  const period = details.rentPeriod ?? 'month'
  return `${formatted} / ${period}`
}
