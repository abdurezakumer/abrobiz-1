export type Language = 'en' | 'am' | 'or'
export type PaymentCurrency = 'ETB' | 'EUR' | 'USD'
export type TemplateSlug = string
export type Role = 'admin' | 'super_admin' | 'owner'
export type AdminRole = 'none' | 'super_admin' | 'operations' | 'support' | 'finance' | 'content' | 'marketing_admin' | 'sales_person'
export type StorefrontVisualStyle = 'minimal' | 'grid' | 'warm' | 'aurora' | 'luxury' | 'heritage'
export type TemplateComposition =
  | 'editorial' | 'split' | 'bento' | 'minimal' | 'hospitality' | 'corporate'
  | 'fitness-command' | 'fitness-coach' | 'fitness-personal' | 'fitness-athletic' | 'fitness-club'
  | 'clinical-trust' | 'clinical-smile' | 'clinical-cosmetic'
  | 'spa-ritual' | 'spa-wellness' | 'spa-balance'
  | 'massage-therapy' | 'massage-flow' | 'massage-wellness'
  | 'salon-editorial' | 'salon-studio' | 'salon-fashion'
  | 'barber-luxe' | 'barber-modern' | 'barber-classic'

export interface TemplateConfig {
  bg?: string
  card?: string
  text?: string
  textDim?: string
  border?: string
  heroBg?: string
  visualStyle?: StorefrontVisualStyle
  layout?: 'standard' | 'restaurant-cafe'
  headingFont?: string
  /** Presentation metadata. Kept in config for backwards compatibility with the existing templates table. */
  composition?: TemplateComposition
  category?: string
  supportedBusinessTypes?: string[]
  features?: string[]
  version?: string
  status?: 'DRAFT' | 'ACTIVE' | 'DEPRECATED'
}

export interface Template {
  id: string
  slug: string
  name: string
  description: string
  repoUrl?: string
  previewUrl?: string
  config: TemplateConfig
  isBuiltin: boolean
  isActive: boolean
  sortOrder: number
  createdAt: string
}

export interface Translation {
  name: string
  description: string
}

export interface PropertyListingDetails {
  transaction: 'sale' | 'rent'
  propertyType?: string
  bedrooms?: number
  bathrooms?: number
  areaSqm?: number
  floor?: string
  furnished?: 'furnished' | 'semi-furnished' | 'unfurnished'
  rentPeriod?: 'month' | 'week' | 'day'
  neighborhood?: string
  amenities?: string[]
  gallery?: string[]
  videoUrl?: string
}

export interface ItemTranslations {
  en?: Translation
  am?: Translation
  or?: Translation
  /** Structured real-estate details; stored in the existing catalog JSONB. */
  property?: PropertyListingDetails
}

export interface Profile {
  id: string
  role: Role
  platformId: string
  adminRole: AdminRole
  name: string
  phone: string
  email?: string // populated client-side from auth session, not stored on profiles
  emailVerifiedAt?: string | null
  termsAcceptedAt?: string | null
  privacyAcceptedAt?: string | null
  legalVersion?: string | null
  marketingPolicyAcceptedAt?: string | null
  marketingPolicyVersion?: string | null
  referralPromptCompletedAt?: string | null
}

export interface BusinessCategory {
  id: string
  slug: string
  label: string
  itemLabel: string
  categoryLabel: string
  icon: string
  sortOrder: number
  isActive: boolean
}

export interface OpeningHours {
  open: string
  close: string
  closed: boolean
}

export type WeeklyHours = Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', OpeningHours>

export interface BusinessSocial {
  facebookUrl?: string
  instagramUrl?: string
  tiktokUrl?: string
  telegramHandle?: string
}

export type SeoFieldSource = 'automatic' | 'owner_customized' | 'ai_generated' | 'admin_managed'

export interface Business {
  id: string
  ownerId: string
  categoryId: string | null
  name: string
  slug: string
  description: string
  aboutContent: string
  galleryUrls: string[]
  logoUrl?: string
  coverUrl?: string
  phone: string
  email: string
  address: string
  mapsUrl: string
  templateSlug: TemplateSlug
  languages: Language[]
  accentColor: string
  openingHours: WeeklyHours
  social: BusinessSocial
  currency: string
  timezone: string
  isPublished: boolean
  isBlocked: boolean
  blockedReason?: string
  seoTitle?: string
  seoDescription?: string
  seoImageUrl?: string
  seoIndexingEnabled?: boolean
  seoTitleSource?: SeoFieldSource
  seoDescriptionSource?: SeoFieldSource
  seoImageSource?: SeoFieldSource
  seoContentVersion?: number
  seoLastGeneratedAt?: string
  createdAt: string
}

export interface Category {
  id: string
  businessId: string
  name: string
  icon: string
  sortOrder: number
  isHidden: boolean
  translations?: { am?: string; or?: string }
}

export interface Item {
  id: string
  businessId: string
  categoryId: string
  imageUrl?: string
  price: number
  isAvailable: boolean
  isFeatured: boolean
  sortOrder: number
  translations: ItemTranslations
}

export type BillingInterval = 'month' | 'year'

export interface PlanFeatureFlags {
  bookings: boolean
  ordering: boolean
  reviews: boolean
  aiCopy?: boolean
}

export interface Plan {
  id: string
  slug: string
  name: string
  priceEtb: number
  billingInterval: BillingInterval
  features: string[]
  featureFlags: PlanFeatureFlags
  isTrial: boolean
  trialDays?: number
  isActive: boolean
  sortOrder: number
  monthlyPriceEtb?: number
  annualPriceEtb?: number
  discountType?: 'none' | 'percent' | 'fixed'
  discountValue?: number
  discountLabel?: string
  discountStartsAt?: string | null
  discountEndsAt?: string | null
}

export interface PaymentMethod {
  id: string
  name: string
  currency: PaymentCurrency
  accountName: string
  accountNumber: string
  instructions: string
  isActive: boolean
  sortOrder: number
  monthlyPriceEtb?: number
  annualPriceEtb?: number
  discountType?: 'none' | 'percent' | 'fixed'
  discountValue?: number
  discountLabel?: string
  discountStartsAt?: string | null
  discountEndsAt?: string | null
}

export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'cancelled'

export interface Subscription {
  id: string
  businessId: string
  planId: string | null
  plan?: Plan
  status: SubscriptionStatus
  startDate: string
  endDate: string | null
  autoRenew: boolean
}

export type OrderStatus = 'pending' | 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled'
export type FulfillmentType = 'pickup' | 'delivery'

export interface OrderItem {
  id: string
  itemId: string | null
  itemName: string
  priceEtb: number
  quantity: number
}

export interface Order {
  id: string
  businessId: string
  customerName: string
  phone: string
  fulfillmentType: FulfillmentType
  address: string
  notes: string
  status: OrderStatus
  totalEtb: number
  createdAt: string
  items: OrderItem[]
}

export type BookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled'

export interface Booking {
  id: string
  businessId: string
  customerName: string
  phone: string
  partySize: number | null
  requestedDate: string
  requestedTime: string
  notes: string
  status: BookingStatus
  createdAt: string
}

export interface Review {
  id: string
  businessId: string
  customerName: string
  rating: number
  comment: string
  isApproved: boolean
  createdAt: string
}

export interface ContactMessage {
  id: string
  businessId: string
  name: string
  email: string
  phone: string
  message: string
  isRead: boolean
  createdAt: string
}

export type PaymentStatus = 'pending' | 'approved' | 'rejected'

export interface PaymentReviewer {
  id: string
  name?: string
  email?: string
  platformId?: string
  role?: string
  adminRole?: string
}

export interface Payment {
  id: string
  businessId: string
  planId: string
  plan?: Plan
  billingCycle: BillingInterval
  amountEtb: number
  paymentMethodId: string | null
  proofUrl?: string
  telegramProofId?: string
  ownerNote: string
  status: PaymentStatus
  reviewedBy?: string
  reviewer?: PaymentReviewer
  reviewedAt?: string
  rejectionReason?: string
  createdAt: string
  business?: { name: string; slug: string }
}
