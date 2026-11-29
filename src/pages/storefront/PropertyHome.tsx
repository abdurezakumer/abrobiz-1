import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowDown, ArrowRight, Bath, BedDouble, Building2, Check, ChevronLeft, ChevronRight, MapPin, Maximize2, MessageCircle, Search, X } from 'lucide-react'
import type { Business, Category, Item, Language } from '../../types'
import type { StorefrontTheme } from '../../lib/storefrontTheme'
import type { GeneratedCopy } from '../../lib/aiCopy'
import type { StorefrontEntitlements, StorefrontLabels } from '../../lib/useStorefrontData'
import { formatPropertyPrice, getPropertyDetails } from '../../lib/propertyListings'
import { safeHttpsUrl, safeImageUrl, safeTel, safeWhatsappUrl } from '../../lib/safeUrl'
import StorefrontReviews from '../../components/StorefrontReviews'
import { AboutSection } from './StorefrontAbout'
import { ContactSection } from './StorefrontContact'

type PropertyHomeProps = {
  business: Business
  categories: Category[]
  items: Item[]
  labels: StorefrontLabels
  lang: Language
  theme: StorefrontTheme
  entitlements: StorefrontEntitlements
  copy?: GeneratedCopy
}

type TransactionFilter = 'all' | 'sale' | 'rent'

export default function PropertyHome({ business, categories, items, labels, lang, theme, entitlements, copy }: PropertyHomeProps) {
  const reduceMotion = useReducedMotion()
  const [transaction, setTransaction] = useState<TransactionFilter>('all')
  const [search, setSearch] = useState('')
  const [bedrooms, setBedrooms] = useState('any')
  const [selected, setSelected] = useState<Item | null>(null)
  const [activePhoto, setActivePhoto] = useState(0)
  const visibleCategoryIds = useMemo(() => new Set(categories.map(category => category.id)), [categories])
  const available = useMemo(() => items.filter(item => item.isAvailable && visibleCategoryIds.has(item.categoryId)), [items, visibleCategoryIds])
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return available.filter(item => {
      const details = getPropertyDetails(item)
      if (transaction !== 'all' && details.transaction !== transaction) return false
      if (bedrooms !== 'any' && (details.bedrooms ?? 0) < Number(bedrooms)) return false
      const categoryName = categories.find(category => category.id === item.categoryId)?.name ?? ''
      const text = [item.translations[lang]?.name, item.translations.en?.name, item.translations[lang]?.description, item.translations.en?.description, details.neighborhood, details.propertyType, categoryName].filter(Boolean).join(' ').toLocaleLowerCase()
      return !query || text.includes(query)
    })
  }, [available, bedrooms, categories, lang, search, transaction])
  const cover = safeImageUrl(business.coverUrl)
  const featuredProperty = available.find(item => item.isFeatured) ?? available[0]
  const featuredPropertyName = featuredProperty?.translations[lang]?.name || featuredProperty?.translations.en?.name
  const featuredPropertyDetails = featuredProperty ? getPropertyDetails(featuredProperty) : undefined
  const featuredPropertyImage = featuredProperty
    ? safeImageUrl(featuredProperty.imageUrl) ?? featuredPropertyDetails?.gallery?.map(safeImageUrl).find((url): url is string => Boolean(url)) ?? null
    : null
  const heroImage = featuredPropertyImage ?? cover
  const listingCount = available.length
  const saleCount = available.filter(item => getPropertyDetails(item).transaction === 'sale').length
  const rentCount = listingCount - saleCount

  const selectListing = (item: Item) => {
    setActivePhoto(0)
    setSelected(item)
  }

  useEffect(() => {
    if (!selected) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKey)
    }
  }, [selected])

  return (
    <>
      <style>{`
        .property-hero-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(280px,.8fr); align-items:center; gap:clamp(28px,7vw,88px); }
        .property-listing-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:18px; }
        .property-spec-grid { display:flex; gap:14px; flex-wrap:wrap; }
        .property-detail-layout { display:grid; grid-template-columns:minmax(0,1.15fr) minmax(280px,.85fr); gap:24px; }
        .property-filter-row { display:flex; align-items:center; gap:9px; flex-wrap:wrap; }
        .property-photo-thumb { width:72px; height:60px; flex:0 0 auto; object-fit:cover; border-radius:9px; border:2px solid transparent; cursor:pointer; }
        .property-photo-thumb[aria-pressed="true"] { border-color:var(--property-accent); }
        .property-focus:focus-visible { outline:3px solid var(--property-accent, #D4A853); outline-offset:3px; }
        @media(max-width:850px){.property-listing-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.property-hero-grid{grid-template-columns:1fr}.property-detail-layout{grid-template-columns:1fr}}
        @media(max-width:560px){.property-listing-grid{grid-template-columns:1fr}.property-hero-visual{min-height:260px!important}.property-filters{align-items:stretch!important}.property-search{width:100%!important}.property-detail-panel{padding:18px!important}}
        @media(prefers-reduced-motion:reduce){.property-motion{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
      `}</style>

      <section id="home" style={{ position: 'relative', overflow: 'hidden', background: theme.heroBg, color: theme.text, borderBottom: `1px solid ${theme.border}`, ['--property-accent' as string]: business.accentColor } as React.CSSProperties}>
        <div style={{ position: 'absolute', inset: 0, opacity: cover ? 0.22 : 1, background: cover ? `linear-gradient(90deg, ${theme.heroBg} 0%, ${theme.heroBg}df 54%, transparent 100%), url("${cover}") center/cover` : `radial-gradient(ellipse at 82% 28%, ${business.accentColor}26, transparent 42%), radial-gradient(ellipse at 18% 100%, ${business.accentColor}12, transparent 42%)` }} />
        <div className="property-hero-grid" style={{ position: 'relative', maxWidth: 1200, margin: '0 auto', padding: 'clamp(64px, 10vw, 116px) 24px 74px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: business.accentColor, fontSize: 11, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}><Building2 size={15} /> {labels.label} · {listingCount} available</div>
            <h1 style={{ maxWidth: 740, margin: '20px 0 14px', fontFamily: theme.headingFont, fontSize: 'clamp(42px, 7vw, 82px)', lineHeight: .98, letterSpacing: '-.045em' }}>{business.name}</h1>
            {business.description && <p style={{ maxWidth: 560, margin: 0, color: theme.textDim, fontSize: 16, lineHeight: 1.75 }}>{business.description}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 26 }}>
              <a href="#menu" className="property-focus" style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: '13px 18px', borderRadius: 999, background: business.accentColor, color: '#10120F', textDecoration: 'none', fontSize: 13, fontWeight: 800 }}>Explore listings <ArrowDown size={15} /></a>
              <a href="#contact" className="property-focus" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 17px', borderRadius: 999, border: `1px solid ${theme.border}`, color: theme.text, textDecoration: 'none', fontSize: 13, fontWeight: 650 }}>Talk to our team <ArrowRight size={15} /></a>
            </div>
          </div>
          <div className="property-hero-visual" style={{ position: 'relative', minHeight: 380, overflow: 'hidden', borderRadius: 24, border: `1px solid ${theme.border}`, background: `linear-gradient(145deg, ${theme.card}, ${theme.bg})`, boxShadow: `0 28px 70px ${business.accentColor}16` }}>
            {heroImage && <img src={heroImage} alt={featuredPropertyImage ? `${featuredPropertyName ?? 'Featured apartment'} listing` : `${business.name} property agency`} width={1000} height={800} fetchPriority="high" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
            <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: heroImage ? 'linear-gradient(180deg, rgba(7,12,10,.08) 20%, rgba(7,12,10,.78) 100%)' : `linear-gradient(145deg, ${business.accentColor}12, transparent 68%)` }} />
            {safeImageUrl(business.logoUrl) && <img src={safeImageUrl(business.logoUrl) ?? undefined} alt={`${business.name} logo`} width={62} height={62} style={{ position: 'absolute', top: 18, left: 18, width: 62, height: 62, objectFit: 'cover', borderRadius: 16, border: `1px solid ${theme.border}` }} />}
            {featuredPropertyName && <div style={{ position: 'absolute', right: 18, bottom: 105, left: 18, color: heroImage ? '#fff' : theme.text }}><span style={{ display: 'block', marginBottom: 5, fontSize: 9.5, fontWeight: 800, letterSpacing: 1.5, textTransform: 'uppercase', opacity: .78 }}>Featured property</span><strong style={{ display: 'block', fontFamily: theme.headingFont, fontSize: 23, lineHeight: 1.1 }}>{featuredPropertyName}</strong>{featuredProperty && featuredPropertyDetails && <span style={{ display: 'block', marginTop: 6, fontSize: 12, opacity: .84 }}>{formatPropertyPrice(featuredProperty.price, business.currency, featuredPropertyDetails)}</span>}</div>}
            <div style={{ position: 'absolute', right: 18, bottom: 18, left: 18, display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
              <HeroMetric value={listingCount} label="Available" theme={theme} accent={business.accentColor} />
              <HeroMetric value={saleCount} label="For sale" theme={theme} accent={business.accentColor} />
              <HeroMetric value={rentCount} label="For rent" theme={theme} accent={business.accentColor} />
            </div>
          </div>
        </div>
      </section>

      <section id="menu" style={{ scrollMarginTop: 78, padding: 'clamp(46px, 7vw, 82px) 22px 78px', background: theme.bg, color: theme.text }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 20, flexWrap: 'wrap', marginBottom: 24 }}>
            <div><span style={{ color: business.accentColor, fontSize: 11, fontWeight: 800, letterSpacing: 1.7, textTransform: 'uppercase' }}>Find your next place</span><h2 style={{ margin: '8px 0 0', fontFamily: theme.headingFont, fontSize: 'clamp(30px, 4.5vw, 48px)', letterSpacing: '-.035em' }}>Available properties</h2><p style={{ margin: '9px 0 0', maxWidth: 560, color: theme.textDim, lineHeight: 1.6, fontSize: 13.5 }}>Explore real listings and open any property for its full details and photos.</p></div>
            <span style={{ padding: '8px 12px', borderRadius: 99, border: `1px solid ${theme.border}`, color: theme.textDim, fontSize: 12 }}>{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}</span>
          </div>
          <div className="property-filter-row property-filters" style={{ marginBottom: 22 }}>
            {(['all', 'sale', 'rent'] as const).map(filter => <button key={filter} type="button" aria-pressed={transaction === filter} onClick={() => setTransaction(filter)} className="property-focus" style={{ padding: '9px 14px', border: `1px solid ${transaction === filter ? business.accentColor : theme.border}`, borderRadius: 999, background: transaction === filter ? `${business.accentColor}20` : theme.card, color: theme.text, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>{filter === 'all' ? 'All properties' : filter === 'sale' ? 'For sale' : 'For rent'}</button>)}
            <label className="property-search" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 220, marginLeft: 'auto', padding: '0 12px', border: `1px solid ${theme.border}`, borderRadius: 12, background: theme.card, color: theme.textDim }}><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search area or property" aria-label="Search properties by area or title" style={{ width: 225, maxWidth: '100%', padding: '11px 0', border: 0, outline: 0, background: 'transparent', color: theme.text, font: 'inherit', fontSize: 12.5 }} /></label>
            <select aria-label="Minimum bedrooms" value={bedrooms} onChange={event => setBedrooms(event.target.value)} style={{ padding: '11px 12px', border: `1px solid ${theme.border}`, borderRadius: 12, background: theme.card, color: theme.text, font: 'inherit', fontSize: 12.5 }}><option value="any">Any bedrooms</option><option value="1">1+ bedrooms</option><option value="2">2+ bedrooms</option><option value="3">3+ bedrooms</option><option value="4">4+ bedrooms</option></select>
          </div>
          {filtered.length ? <div className="property-listing-grid">{filtered.map(item => <PropertyCard key={item.id} item={item} category={categories.find(category => category.id === item.categoryId)?.name} business={business} theme={theme} lang={lang} onOpen={() => selectListing(item)} reduceMotion={Boolean(reduceMotion)} />)}</div> : (
            <div style={{ padding: '58px 20px', textAlign: 'center', border: `1px dashed ${theme.border}`, borderRadius: 20, background: theme.card }}><Building2 size={28} color={business.accentColor} style={{ marginBottom: 10 }} /><h3 style={{ margin: '0 0 7px', fontFamily: theme.headingFont, fontSize: 22 }}>{available.length ? 'No matching properties' : 'New listings are on the way'}</h3><p style={{ margin: 0, color: theme.textDim, fontSize: 13 }}>{available.length ? 'Try changing your search or filters.' : 'Please contact us and tell us what kind of home you are looking for.'}</p>{available.length > 0 && <button type="button" onClick={() => { setSearch(''); setBedrooms('any'); setTransaction('all') }} style={{ marginTop: 15, padding: '9px 14px', border: 0, borderRadius: 99, background: business.accentColor, color: '#10120F', fontWeight: 750, cursor: 'pointer' }}>Clear filters</button>}</div>
          )}
        </div>
      </section>

      {(business.aboutContent || business.description || copy?.about?.description) && <section id="about" style={{ scrollMarginTop: 78, borderTop: `1px solid ${theme.border}`, background: theme.bg, color: theme.text }}><AboutSection business={business} theme={theme} copy={copy} /></section>}
      {entitlements.reviews && <StorefrontReviews businessId={business.id} accentColor={business.accentColor} theme={theme} />}
      <section id="contact" style={{ scrollMarginTop: 78, borderTop: `1px solid ${theme.border}`, background: theme.bg, color: theme.text }}><ContactSection business={business} lang={lang} theme={theme} copy={copy} /></section>

      {selected && <PropertyDetailsDialog item={selected} business={business} category={categories.find(category => category.id === selected.categoryId)?.name} theme={theme} lang={lang} activePhoto={activePhoto} setActivePhoto={setActivePhoto} onClose={() => setSelected(null)} />}
    </>
  )
}

function HeroMetric({ value, label, theme, accent }: { value: number; label: string; theme: StorefrontTheme; accent: string }) {
  return <div style={{ padding: '13px 10px', border: `1px solid ${theme.border}`, borderRadius: 13, background: `${theme.bg}e8`, backdropFilter: 'blur(14px)', textAlign: 'center' }}><strong style={{ display: 'block', color: accent, fontFamily: theme.headingFont, fontSize: 23 }}>{value}</strong><span style={{ color: theme.textDim, fontSize: 10.5 }}>{label}</span></div>
}

function PropertyCard({ item, category, business, theme, lang, onOpen, reduceMotion }: { item: Item; category?: string; business: Business; theme: StorefrontTheme; lang: Language; onOpen: () => void; reduceMotion: boolean }) {
  const details = getPropertyDetails(item)
  const name = item.translations[lang]?.name || item.translations.en?.name || 'Property'
  const description = item.translations[lang]?.description || item.translations.en?.description
  const image = safeImageUrl(item.imageUrl) ?? details.gallery?.map(safeImageUrl).find((url): url is string => Boolean(url)) ?? null
  return (
    <motion.article initial={reduceMotion ? false : { opacity: 0, y: 18 }} whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }} viewport={{ once: true, amount: .12 }} transition={{ duration: .38 }} style={{ overflow: 'hidden', border: `1px solid ${theme.border}`, borderRadius: 18, background: theme.card, boxShadow: '0 14px 40px rgba(15,25,20,.07)' }}>
      <button type="button" onClick={onOpen} className="property-focus" aria-label={`View details for ${name}`} style={{ display: 'block', position: 'relative', width: '100%', height: 240, padding: 0, border: 0, textAlign: 'left', background: `linear-gradient(145deg, ${theme.heroBg}, ${business.accentColor}22)`, cursor: 'pointer' }}>
        {image && <img src={image} alt={`${name} property`} width={900} height={600} loading="lazy" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        {!image && <Building2 size={38} color={`${business.accentColor}99`} style={{ position: 'absolute', left: 'calc(50% - 19px)', top: 'calc(50% - 19px)' }} />}
        <span style={{ position: 'absolute', top: 13, left: 13, padding: '7px 10px', borderRadius: 99, background: theme.bg, color: theme.text, fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em' }}>{details.transaction === 'rent' ? 'For rent' : 'For sale'}</span>
        {item.isFeatured && <span style={{ position: 'absolute', top: 13, right: 13, padding: '7px 10px', borderRadius: 99, background: business.accentColor, color: '#10120F', fontSize: 10, fontWeight: 800 }}>FEATURED</span>}
      </button>
      <div style={{ padding: '17px 17px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}><div style={{ minWidth: 0 }}><div style={{ color: business.accentColor, fontSize: 10, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase' }}>{details.propertyType ?? category ?? 'Property'}</div><h3 style={{ margin: '6px 0 0', fontFamily: theme.headingFont, fontSize: 21, lineHeight: 1.15 }}>{name}</h3></div><strong style={{ flexShrink: 0, color: business.accentColor, fontSize: 14, textAlign: 'right' }}>{formatPropertyPrice(item.price, business.currency, details)}</strong></div>
        {details.neighborhood && <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 10, color: theme.textDim, fontSize: 12 }}><MapPin size={14} color={business.accentColor} />{details.neighborhood}</div>}
        <PropertySpecs details={details} theme={theme} />
        {description && <p style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: 38, margin: '12px 0 14px', color: theme.textDim, fontSize: 12.5, lineHeight: 1.55 }}>{description}</p>}
        <button type="button" onClick={onOpen} className="property-focus" style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', padding: '11px 13px', border: `1px solid ${theme.border}`, borderRadius: 10, background: theme.bg, color: theme.text, cursor: 'pointer', fontWeight: 750, fontSize: 12.5 }}>View property <ArrowRight size={15} color={business.accentColor} /></button>
      </div>
    </motion.article>
  )
}

function PropertySpecs({ details, theme }: { details: ReturnType<typeof getPropertyDetails>; theme: StorefrontTheme }) {
  const specs = [details.bedrooms !== undefined && { icon: <BedDouble size={14} />, text: `${details.bedrooms} bed` }, details.bathrooms !== undefined && { icon: <Bath size={14} />, text: `${details.bathrooms} bath` }, details.areaSqm !== undefined && { icon: <Maximize2 size={14} />, text: `${details.areaSqm} m²` }].filter(Boolean) as { icon: React.ReactNode; text: string }[]
  return specs.length ? <div className="property-spec-grid" style={{ marginTop: 13, color: theme.textDim, fontSize: 11.5 }}>{specs.map(spec => <span key={spec.text} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>{spec.icon}{spec.text}</span>)}</div> : null
}

function PropertyDetailsDialog({ item, business, category, theme, lang, activePhoto, setActivePhoto, onClose }: { item: Item; business: Business; category?: string; theme: StorefrontTheme; lang: Language; activePhoto: number; setActivePhoto: (index: number) => void; onClose: () => void }) {
  const details = getPropertyDetails(item)
  const name = item.translations[lang]?.name || item.translations.en?.name || 'Property'
  const description = item.translations[lang]?.description || item.translations.en?.description
  const gallery = [...new Set([safeImageUrl(item.imageUrl), ...(details.gallery ?? []).map(safeImageUrl)].filter((url): url is string => Boolean(url)))].slice(0, 8)
  const activeImage = gallery[activePhoto] ?? gallery[0]
  const videoUrl = safeHttpsUrl(details.videoUrl)
  const whatsapp = safeWhatsappUrl(business.phone)
  const whatsappHref = whatsapp ? `${whatsapp}?text=${encodeURIComponent(`Hello ${business.name}, I am interested in ${name}${details.neighborhood ? ` in ${details.neighborhood}` : ''}.` )}` : null
  const tel = safeTel(business.phone)
  return (
    <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(5,8,8,.72)', backdropFilter: 'blur(8px)' }}>
      <article role="dialog" aria-modal="true" aria-labelledby="property-dialog-title" className="property-detail-panel" style={{ position: 'relative', width: 'min(1040px,100%)', maxHeight: 'min(90vh,900px)', overflowY: 'auto', padding: 24, border: `1px solid ${theme.border}`, borderRadius: 22, background: theme.bg, color: theme.text, boxShadow: '0 30px 100px rgba(0,0,0,.38)' }}>
        <button type="button" onClick={onClose} aria-label="Close property details" className="property-focus" style={{ position: 'sticky', top: 0, zIndex: 2, float: 'right', width: 40, height: 40, display: 'grid', placeItems: 'center', border: `1px solid ${theme.border}`, borderRadius: 99, background: theme.bg, color: theme.text, cursor: 'pointer' }}><X size={19} /></button>
        <div className="property-detail-layout">
          <div>
            <div style={{ position: 'relative', overflow: 'hidden', minHeight: 300, borderRadius: 16, background: theme.heroBg }}>
              {activeImage && <img src={activeImage} alt={`${name} property photo ${activePhoto + 1}`} width={1200} height={800} decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
              {!activeImage && <Building2 size={42} color={business.accentColor} style={{ position: 'absolute', left: 'calc(50% - 21px)', top: 'calc(50% - 21px)' }} />}
              {gallery.length > 1 && <><button type="button" aria-label="Previous photo" onClick={() => setActivePhoto((activePhoto - 1 + gallery.length) % gallery.length)} style={galleryArrow('left')}><ChevronLeft size={21} /></button><button type="button" aria-label="Next photo" onClick={() => setActivePhoto((activePhoto + 1) % gallery.length)} style={galleryArrow('right')}><ChevronRight size={21} /></button><span style={{ position: 'absolute', right: 12, bottom: 12, padding: '6px 9px', borderRadius: 99, background: 'rgba(0,0,0,.68)', color: '#fff', fontSize: 11 }}>{Math.min(activePhoto + 1, gallery.length)} / {gallery.length}</span></>}
            </div>
            {gallery.length > 1 && <div style={{ display: 'flex', gap: 8, overflowX: 'auto', marginTop: 10, paddingBottom: 4 }}>{gallery.map((url, index) => <button key={url} type="button" aria-label={`Show photo ${index + 1}`} aria-pressed={activePhoto === index} onClick={() => setActivePhoto(index)} className="property-photo-thumb" style={{ background: `url("${url}") center/cover` }} />)}</div>}
          </div>
          <div style={{ padding: '8px 4px 6px' }}>
            <span style={{ display: 'inline-flex', padding: '7px 10px', borderRadius: 99, background: `${business.accentColor}22`, color: business.accentColor, fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }}>{details.transaction === 'rent' ? 'For rent' : 'For sale'} · {details.propertyType ?? category ?? 'Property'}</span>
            <h2 id="property-dialog-title" style={{ maxWidth: 500, margin: '15px 0 8px', fontFamily: theme.headingFont, fontSize: 'clamp(28px,4vw,42px)', lineHeight: 1.08 }}>{name}</h2>
            <strong style={{ display: 'block', marginTop: 14, color: business.accentColor, fontFamily: theme.headingFont, fontSize: 25 }}>{formatPropertyPrice(item.price, business.currency, details)}</strong>
            {details.neighborhood && <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 13, color: theme.textDim, fontSize: 13 }}><MapPin size={16} color={business.accentColor} />{details.neighborhood}</div>}
            <PropertySpecs details={details} theme={theme} />
            {(details.floor || details.furnished) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>{details.floor && <DetailPill label="Floor" value={details.floor} theme={theme} accent={business.accentColor} />}{details.furnished && <DetailPill label="Furnishing" value={details.furnished.replace('-', ' ')} theme={theme} accent={business.accentColor} />}</div>}
            {description && <p style={{ color: theme.textDim, fontSize: 14, lineHeight: 1.75, marginTop: 20 }}>{description}</p>}
            {videoUrl && <section aria-label={`${name} video tour`} style={{ marginTop: 18 }}><h3 style={{ margin: '0 0 8px', fontFamily: theme.headingFont, fontSize: 17 }}>Property video tour</h3><video src={videoUrl} controls playsInline preload="none" poster={activeImage} style={{ display: 'block', width: '100%', maxHeight: 420, borderRadius: 14, background: '#090b0b' }}>Your browser does not support video playback.</video></section>}
            {details.amenities?.length ? <div style={{ marginTop: 20 }}><h3 style={{ margin: '0 0 10px', fontFamily: theme.headingFont, fontSize: 18 }}>Features & amenities</h3><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{details.amenities.map(amenity => <span key={amenity} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 10px', borderRadius: 99, border: `1px solid ${theme.border}`, color: theme.textDim, fontSize: 11.5 }}><Check size={13} color={business.accentColor} />{amenity}</span>)}</div></div> : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, marginTop: 25 }}>
              {whatsappHref && <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="property-focus" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px 16px', borderRadius: 10, background: business.accentColor, color: '#10120F', textDecoration: 'none', fontWeight: 800, fontSize: 12.5 }}><MessageCircle size={16} /> Enquire on WhatsApp</a>}
              {tel && <a href={tel} className="property-focus" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '11px 15px', borderRadius: 10, border: `1px solid ${theme.border}`, color: theme.text, textDecoration: 'none', fontWeight: 700, fontSize: 12.5 }}>Call {business.name}</a>}
              {!whatsappHref && !tel && <a href="#contact" onClick={onClose} className="property-focus" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderRadius: 10, background: business.accentColor, color: '#10120F', textDecoration: 'none', fontWeight: 800, fontSize: 12.5 }}>Send an enquiry <ArrowRight size={15} /></a>}
            </div>
          </div>
        </div>
      </article>
    </div>
  )
}

function DetailPill({ label, value, theme, accent }: { label: string; value: string; theme: StorefrontTheme; accent: string }) {
  return <span style={{ padding: '8px 10px', borderRadius: 10, background: theme.card, border: `1px solid ${theme.border}`, color: theme.textDim, fontSize: 11.5 }}><strong style={{ color: accent, textTransform: 'capitalize' }}>{label}:</strong> {value}</span>
}

function galleryArrow(side: 'left' | 'right'): React.CSSProperties {
  return { position: 'absolute', top: 'calc(50% - 20px)', [side]: 12, width: 40, height: 40, display: 'grid', placeItems: 'center', border: '1px solid rgba(255,255,255,.4)', borderRadius: 99, background: 'rgba(0,0,0,.54)', color: '#fff', cursor: 'pointer' }
}
