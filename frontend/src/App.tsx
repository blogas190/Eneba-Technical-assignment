import { FormEvent, useEffect, useMemo, useState } from 'react'
import { apiUrl } from './api'

type Game = { id: number; title: string; platform: string; region: string; genre: string; price: number; rating: number; available_keys: number; offer_id?: number; seller_name?: string }
type GameOffer = { offer_id: number; game_id: number; seller_name: string; platform: string; region: string; price: number; seller_rating: number; delivery: string }
type GameReview = { review_id: number; game_id: number; username: string; rating: number; text: string; created_at: string }
type Customer = { customer_id: number; username: string; email: string; birth_date?: string; phone_number?: string }
type OrderItem = { order_item_id: number; game_id: number; title: string; platform: string; region: string; price: number }
type Order = { order_id: number; created_at: string; items: OrderItem[] }
type Route = { view: 'home' | 'games' | 'search' | 'categories' | 'deals' | 'how' | 'detail' | 'cart' | 'checkout' | 'account' | 'profile' | 'password' | 'email'; query: string; gameId?: number }

const platforms = ['PC', 'PlayStation 5', 'Xbox Series X|S', 'Nintendo Switch']
const regions = ['EU', 'US', 'UK', 'Global']
const genres = ['Action', 'RPG', 'Adventure', 'Shooter', 'Sports', 'Simulation', 'Strategy']
const gameColors = ['violet', 'blue', 'pink', 'orange', 'green', 'indigo']

function levenshteinDistance(first: string, second: string): number {
  const previous = Array.from({ length: second.length + 1 }, (_, index) => index)
  for (let row = 1; row <= first.length; row += 1) {
    const current = [row]
    for (let column = 1; column <= second.length; column += 1) {
      current[column] = first[row - 1] === second[column - 1]
        ? previous[column - 1]
        : Math.min(previous[column - 1], previous[column], current[column - 1]) + 1
    }
    previous.splice(0, previous.length, ...current)
  }
  return previous[second.length]
}

function similarity(first: string, second: string): number {
  const left = first.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const right = second.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!left || !right) return 0
  return 1 - levenshteinDistance(left, right) / Math.max(left.length, right.length)
}

function normalizedWords(value: string): string[] {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter(Boolean)
}

function gameSimilarity(game: Game, query: string): number {
  const queryWords = normalizedWords(query)
  const gameWords = normalizedWords(`${game.title} ${game.platform} ${game.region} ${game.genre}`)
  if (!queryWords.length || !gameWords.length) return 0

  const wordScore = queryWords.reduce((total, word) => {
    const bestWordScore = Math.max(...gameWords.map((candidate) => {
      if (candidate.includes(word) || word.includes(candidate)) return 1
      return similarity(word, candidate)
    }))
    return total + bestWordScore
  }, 0) / queryWords.length

  return Math.max(similarity(query, game.title), wordScore)
}

function gameMatchesQuery(game: Game, query: string): boolean {
  return !query.trim() || gameSimilarity(game, query) >= 0.52
}

function findSimilarGames(games: Game[], query: string): Game[] {
  return games.map((game) => ({ game, score: gameSimilarity(game, query) }))
    .filter(({ score }) => score >= 0.38)
    .sort((first, second) => second.score - first.score)
    .slice(0, 4)
    .map(({ game }) => game)
}

function readRoute(): Route {
  const path = window.location.pathname.replace(/\/$/, '') || '/'
  const params = new URLSearchParams(window.location.search)
  const match = path.match(/^\/game\/(\d+)$/)
  if (match) return { view: 'detail', gameId: Number(match[1]), query: '' }
  if (path === '/search') return { view: 'search', query: params.get('q') ?? '' }
  if (path === '/games') return { view: 'games', query: '' }
  if (path === '/categories') return { view: 'categories', query: '' }
  if (path === '/deals') return { view: 'deals', query: '' }
  if (path === '/how-it-works') return { view: 'how', query: '' }
  if (path === '/cart') return { view: 'cart', query: '' }
  if (path === '/checkout') return { view: 'checkout', query: '' }
  if (path === '/account') return { view: 'account', query: '' }
  if (path === '/profile') return { view: 'profile', query: '' }
  if (path === '/change-password') return { view: 'password', query: '' }
  if (path === '/change-email') return { view: 'email', query: '' }
  return { view: 'home', query: '' }
}

function App() {
  const [games, setGames] = useState<Game[]>([])
  const [route, setRoute] = useState<Route>(readRoute)
  const [searchInput, setSearchInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [cart, setCart] = useState<Game[]>(() => JSON.parse(localStorage.getItem('eneba-cart') ?? '[]') as Game[])
  const [customer, setCustomer] = useState<Customer | null>(() => JSON.parse(localStorage.getItem('eneba-customer') ?? 'null') as Customer | null)

  useEffect(() => localStorage.setItem('eneba-cart', JSON.stringify(cart)), [cart])
  useEffect(() => customer ? localStorage.setItem('eneba-customer', JSON.stringify(customer)) : localStorage.removeItem('eneba-customer'), [customer])
  useEffect(() => {
    fetch(apiUrl('/games')).then((response) => {
      if (!response.ok) throw new Error('Could not load games')
      return response.json() as Promise<Game[]>
    }).then(setGames).catch(() => setGames([])).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const onPopState = () => setRoute(readRoute())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = (path: string) => {
    window.history.pushState({}, '', path)
    setRoute(readRoute())
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const search = (event: FormEvent) => {
    event.preventDefault()
    const value = searchInput.trim()
    navigate(value ? `/search?q=${encodeURIComponent(value)}` : '/search')
  }

  const selectedGame = route.gameId ? games.find((game) => game.id === route.gameId) : undefined
  const addToCart = (game: Game) => setCart((current) => current.some((item) => item.id === game.id) ? current : [...current, game])
  const removeFromCart = (gameId: number) => setCart((current) => current.filter((game) => game.id !== gameId))
  const goToCheckout = () => navigate(customer ? '/checkout' : '/account')
  return <div className="app-shell"><Announcement onNavigate={navigate} /><Header search={searchInput} setSearch={setSearchInput} onSearch={search} onNavigate={navigate} onLogout={() => { setCustomer(null); navigate('/') }} currentView={route.view} cartCount={cart.length} customer={customer} /><CartBar count={cart.length} onNavigate={navigate} />
    {route.view === 'home' && <Home games={games} loading={loading} onNavigate={navigate} openGame={(game) => navigate(`/game/${game.id}`)} />}
    {route.view === 'home' && <HomeMarketplaceBlocks games={games} loading={loading} onNavigate={navigate} openGame={(game) => navigate(`/game/${game.id}`)} />}
    {(route.view === 'games' || route.view === 'search' || route.view === 'deals') && <ListingPage games={games} loading={loading} route={route} onNavigate={navigate} openGame={(game) => navigate(`/game/${game.id}`)} />}
    {route.view === 'categories' && <Categories onNavigate={navigate} />}
    {route.view === 'how' && <HowItWorks />}
    {route.view === 'detail' && selectedGame && <><PurchaseDetails game={selectedGame} onBack={() => navigate('/games')} onBuy={(offer) => { addToCart({ ...selectedGame, offer_id: offer.offer_id, seller_name: offer.seller_name, price: offer.price, platform: offer.platform, region: offer.region }); navigate('/cart') }} /><GameInformationLive game={selectedGame} customer={customer} onNavigate={navigate} /></>}
    {route.view === 'detail' && !selectedGame && <EmptyPage title="Game not found" text="This game is no longer available." onNavigate={() => navigate('/games')} />}
    {route.view === 'cart' && <CartPage cart={cart} removeFromCart={removeFromCart} onNavigate={navigate} goToCheckout={goToCheckout} />}
    {route.view === 'account' && <AccountPage customer={customer} onAuthenticated={(nextCustomer) => { setCustomer(nextCustomer); navigate('/checkout') }} />}
    {route.view === 'profile' && customer && <ProfilePageOrders customer={customer} onCustomerChange={setCustomer} onNavigate={navigate} />}
    {route.view === 'password' && customer && <ChangePasswordPage customer={customer} onBack={() => navigate('/profile')} />}
    {route.view === 'email' && customer && <ChangeEmailPage customer={customer} onCustomerChange={setCustomer} onBack={() => navigate('/profile')} />}
    {route.view === 'checkout' && (customer ? <CheckoutFlowConfirmed cart={cart} customer={customer} onBack={() => navigate('/cart')} onComplete={() => { setCart([]); navigate('/games') }} /> : <AccountPage customer={null} onAuthenticated={(nextCustomer) => { setCustomer(nextCustomer); navigate('/checkout') }} />)}
    <Footer />
  </div>
}

function Announcement({ onNavigate }: { onNavigate: (path: string) => void }) { return <div className="announcement"><span className="announcement-dot" />Fresh deals are waiting for you — discover your next favorite game<button type="button" onClick={() => onNavigate('/deals')}>Explore deals <span>→</span></button></div> }

function HeaderLegacy({ search, setSearch, onSearch, onNavigate, currentView, cartCount, customer }: { search: string; setSearch: (value: string) => void; onSearch: (event: FormEvent) => void; onNavigate: (path: string) => void; currentView: Route['view']; cartCount: number; customer: Customer | null }) {
  const link = (path: string, view: Route['view']) => <a className={currentView === view ? 'nav-active' : ''} href={path} onClick={(event) => { event.preventDefault(); onNavigate(path) }}>{view === 'how' ? 'How it works' : view[0].toUpperCase() + view.slice(1)}</a>
  return <header className="site-header"><a className="brand" href="/" onClick={(event) => { event.preventDefault(); onNavigate('/') }} aria-label="Eneba home"><span className="brand-mark">e</span><span>eneba</span></a><nav className="main-nav" aria-label="Primary navigation">{link('/games', 'games')}{link('/categories', 'categories')}{link('/deals', 'deals')}{link('/how-it-works', 'how')}</nav><form className="header-search" onSubmit={onSearch}><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search games and more" aria-label="Search games and more" /></form><div className="header-actions"><button className="icon-button" type="button" aria-label="Toggle theme">◐</button><button className="text-button" type="button">Log in</button><button className="signup-button" type="button">Sign up</button></div></header>
}

function HeaderLegacy2({ search, setSearch, onSearch, onNavigate, currentView, cartCount, customer }: { search: string; setSearch: (value: string) => void; onSearch: (event: FormEvent) => void; onNavigate: (path: string) => void; currentView: Route['view']; cartCount: number; customer: Customer | null }) {
  const link = (path: string, view: Route['view']) => <a className={currentView === view ? 'nav-active' : ''} href={path} onClick={(event) => { event.preventDefault(); onNavigate(path) }}>{view === 'how' ? 'How it works' : view[0].toUpperCase() + view.slice(1)}</a>
  return <header className="site-header"><a className="brand" href="/" onClick={(event) => { event.preventDefault(); onNavigate('/') }} aria-label="Eneba home"><span className="brand-mark">e</span><span>eneba</span></a><nav className="main-nav" aria-label="Primary navigation">{link('/games', 'games')}{link('/categories', 'categories')}{link('/deals', 'deals')}{link('/how-it-works', 'how')}</nav><form className="header-search" onSubmit={onSearch}><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search games and more" aria-label="Search games and more" /></form><div className="header-actions"><button className="icon-button" type="button" aria-label="Open cart" onClick={() => onNavigate('/cart')}>Cart ({cartCount})</button>{customer ? <><span className="logged-in-label">Signed in as <strong>{customer.username}</strong></span><button className="text-button" type="button" onClick={() => onNavigate('/profile')}>Profile</button></> : <><button className="text-button" type="button" onClick={() => onNavigate('/account')}>Log in</button><button className="signup-button" type="button" onClick={() => onNavigate('/account')}>Sign up</button></>}</div></header>
}

function Header({ search, setSearch, onSearch, onNavigate, onLogout, currentView, cartCount, customer }: { search: string; setSearch: (value: string) => void; onSearch: (event: FormEvent) => void; onNavigate: (path: string) => void; onLogout: () => void; currentView: Route['view']; cartCount: number; customer: Customer | null }) {
  const link = (path: string, view: Route['view']) => <a className={currentView === view ? 'nav-active' : ''} href={path} onClick={(event) => { event.preventDefault(); onNavigate(path) }}>{view === 'how' ? 'How it works' : view[0].toUpperCase() + view.slice(1)}</a>
  return <header className="site-header"><a className="brand" href="/" onClick={(event) => { event.preventDefault(); onNavigate('/') }} aria-label="Eneba home"><span className="brand-mark">e</span><span>eneba</span></a><nav className="main-nav" aria-label="Primary navigation">{link('/games', 'games')}{link('/categories', 'categories')}{link('/deals', 'deals')}{link('/how-it-works', 'how')}</nav><form className="header-search" onSubmit={onSearch}><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search games and more" aria-label="Search games and more" /></form><div className="header-actions"><button className="icon-button" type="button" aria-label="Open cart" onClick={() => onNavigate('/cart')}>Cart ({cartCount})</button>{customer ? <><div className="logged-in-menu"><button className="logged-in-name" type="button">{customer.username}</button><div className="logout-menu"><button type="button" onClick={onLogout}>Log out</button></div></div><button className="text-button" type="button" onClick={() => onNavigate('/profile')}>Profile</button></> : <><button className="text-button" type="button" onClick={() => onNavigate('/account')}>Log in</button><button className="signup-button" type="button" onClick={() => onNavigate('/account')}>Sign up</button></>}</div></header>
}

function Home({ games, loading, onNavigate, openGame }: { games: Game[]; loading: boolean; onNavigate: (path: string) => void; openGame: (game: Game) => void }) { return <main><section className="hero" id="deals"><div className="hero-copy"><p className="kicker">LEVEL UP YOUR COLLECTION</p><h1>Great games.<br /><span>Better prices.</span></h1><p className="hero-text">Discover instant digital game keys from trusted sellers and make every play session count.</p><div className="hero-actions"><button className="primary-button" type="button" onClick={() => onNavigate('/games')}>Browse games <span>→</span></button><button className="secondary-button" type="button" onClick={() => onNavigate('/categories')}>View categories</button></div><div className="hero-proof"><div className="avatar-stack"><span>MK</span><span>ER</span><span>JL</span><span>+</span></div><span><strong>Trusted by gamers</strong><br />Worldwide every day</span></div></div><div className="hero-art"><div className="art-glow" /><div className="floating-badge badge-save">SAVE<br /><strong>70%</strong></div><div className="floating-badge badge-rating">★ 4.9<br /><small>top rated</small></div><div className="hero-game hero-game-back"><span>RPG</span><strong>EPIC<br />WORLDS</strong></div><div className="hero-game hero-game-front"><span>NEW RELEASE</span><strong>PLAY<br /><em>YOUR WAY</em></strong><small>Digital edition</small></div></div></section><section className="benefits"><div><span className="benefit-icon">⚡</span><span><strong>Instant delivery</strong><small>Get your key in seconds</small></span></div><div><span className="benefit-icon">✓</span><span><strong>Secure checkout</strong><small>Protected every step</small></span></div><div><span className="benefit-icon">↗</span><span><strong>Great prices</strong><small>Deals you will love</small></span></div></section><section className="catalog-section"><div className="section-heading"><div><p className="kicker">FIND YOUR NEXT ADVENTURE</p><h2>Top games</h2></div><button type="button" onClick={() => onNavigate('/games')}>Show all <span>→</span></button></div>{loading ? <div className="empty-state">Loading the latest deals...</div> : <div className="game-grid">{games.slice(0, 8).map((game, index) => <GameCard game={game} index={index} openGame={openGame} key={game.id} />)}</div>}</section></main> }

function HomeMarketplaceBlocks({ games, loading, onNavigate, openGame }: { games: Game[]; loading: boolean; onNavigate: (path: string) => void; openGame: (game: Game) => void }) {
  const topSold = useMemo(() => [...games].sort((a, b) => b.rating - a.rating || b.available_keys - a.available_keys).slice(0, 4), [games])
  const bestDeals = useMemo(() => [...games].sort((a, b) => a.price - b.price).slice(0, 4), [games])

  if (loading) return <main className="homepage-blocks"><div className="empty-state">Loading marketplace picks...</div></main>

  return <main className="homepage-blocks">
    <section className="promo-grid">
      <button className="promo-card promo-card-purple" type="button" onClick={() => onNavigate('/deals')}>
        <span className="promo-eyebrow">LIMITED-TIME EVENT</span><strong>Deals for every kind of player</strong><small>Discover price drops, bundles, and digital keys.</small><span className="promo-link">Explore deals -&gt;</span>
      </button>
      <button className="promo-card promo-card-pink" type="button" onClick={() => onNavigate('/categories')}>
        <span className="promo-eyebrow">WEEKLY SPOTLIGHT</span><strong>Find your next obsession</strong><small>Browse fresh releases and community favourites.</small><span className="promo-link">Browse categories -&gt;</span>
      </button>
      <button className="promo-card promo-card-lime" type="button" onClick={() => onNavigate('/games')}>
        <span className="promo-eyebrow">INSTANT DELIVERY</span><strong>Ready when you are</strong><small>Compare platform and region before you buy.</small><span className="promo-link">Shop games -&gt;</span>
      </button>
    </section>
    <section className="catalog-section marketplace-block">
      <div className="section-heading"><div><p className="kicker">WHAT PLAYERS LOVE</p><h2>Top sold games</h2></div><button type="button" onClick={() => onNavigate('/games')}>Show all <span>-&gt;</span></button></div>
      <div className="game-grid">{topSold.map((game, index) => <GameCard key={game.id} game={game} index={index} openGame={openGame} />)}</div>
    </section>
    <section className="catalog-section marketplace-block">
      <div className="section-heading"><div><p className="kicker">SAVE MORE TODAY</p><h2>Best deals</h2></div><button type="button" onClick={() => onNavigate('/deals')}>View all deals <span>-&gt;</span></button></div>
      <div className="game-grid">{bestDeals.map((game, index) => <GameCard key={game.id} game={game} index={index + 4} openGame={openGame} />)}</div>
    </section>
  </main>
}

function ListingPage({ games, loading, route, onNavigate, openGame }: { games: Game[]; loading: boolean; route: Route; onNavigate: (path: string) => void; openGame: (game: Game) => void }) {
  const [platform, setPlatform] = useState('All platforms')
  const [region, setRegion] = useState('All regions')
  const [genre, setGenre] = useState('All genres')
  const [sort, setSort] = useState('Relevance')
  const query = route.query.toLowerCase()
  const results = useMemo(() => games.filter((game) => gameMatchesQuery(game, route.query) && (platform === 'All platforms' || game.platform === platform) && (region === 'All regions' || game.region === region) && (genre === 'All genres' || game.genre === genre)).sort((a, b) => sort === 'Price: low to high' ? a.price - b.price : sort === 'Rating' ? b.rating - a.rating : a.id - b.id), [games, genre, platform, query, region, route.query, sort])
  const suggestions = useMemo(() => findSimilarGames(games, route.query), [games, route.query])
  const hasExactMatch = games.some((game) => `${game.title} ${game.genre} ${game.platform} ${game.region}`.toLowerCase().includes(query))
  const title = route.view === 'search' ? `Search results${route.query ? ` for “${route.query}”` : ''}` : route.view === 'deals' ? 'Today\'s best deals' : 'All games'
  return <main className="listing-page"><div className="page-heading"><p className="kicker">GAME MARKETPLACE</p><h1>{title}</h1><p>Compare digital editions, find your platform, and get your key instantly.</p></div><div className="listing-layout"><aside className="filter-panel"><div className="filter-heading"><strong>Filter results</strong><button type="button" onClick={() => { setPlatform('All platforms'); setRegion('All regions'); setGenre('All genres'); setSort('Relevance') }}>Clear</button></div><label>Platform<select value={platform} onChange={(event) => setPlatform(event.target.value)}><option>All platforms</option>{platforms.map((item) => <option key={item}>{item}</option>)}</select></label><label>Region<select value={region} onChange={(event) => setRegion(event.target.value)}><option>All regions</option>{regions.map((item) => <option key={item}>{item}</option>)}</select></label><label>Genre<select value={genre} onChange={(event) => setGenre(event.target.value)}><option>All genres</option>{genres.map((item) => <option key={item}>{item}</option>)}</select></label></aside><section className="results-panel"><div className="results-toolbar"><span>{results.length} games found</span><label>Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}><option>Relevance</option><option>Price: low to high</option><option>Rating</option></select></label></div>{!loading && route.view === 'search' && route.query && !hasExactMatch && suggestions.length > 0 && <div className="search-correction">Did you mean <button type="button" onClick={() => onNavigate(`/search?q=${encodeURIComponent(suggestions[0].title)}`)}>{suggestions[0].title}</button>?</div>}{loading ? <div className="empty-state">Loading games...</div> : results.length === 0 ? <SearchFallback games={games} query={route.query} onNavigate={() => onNavigate('/games')} openGame={openGame} /> : <div className="game-grid">{results.map((game, index) => <GameCard game={game} index={index} openGame={openGame} key={game.id} />)}</div>}</section></div></main>
}

function Categories({ onNavigate }: { onNavigate: (path: string) => void }) { return <main className="simple-page"><p className="kicker">BROWSE BY CATEGORY</p><h1>Find your next way to play.</h1><p>Explore games by platform and jump straight into the collection you love.</p><div className="category-grid">{platforms.map((platform, index) => <button type="button" className={`category-tile ${gameColors[index]}`} onClick={() => onNavigate(`/search?q=${encodeURIComponent(platform)}`)} key={platform}><strong>{platform}</strong><span>Browse games →</span></button>)}</div></main> }
function SearchFallback({ games, query, onNavigate, openGame }: { games: Game[]; query: string; onNavigate: () => void; openGame: (game: Game) => void }) {
  const suggestions = findSimilarGames(games, query)
  if (!suggestions.length) return <EmptyPage title="No matching games" text="Try changing your search or filters." onNavigate={onNavigate} />
  return <div className="suggestion-results"><h2>No exact match</h2><p>Did you mean one of these games?</p><div className="suggestion-grid">{suggestions.map((game, index) => <GameCard game={game} index={index} openGame={openGame} key={game.id} />)}</div></div>
}

function HowItWorks() { return <main className="simple-page"><p className="kicker">SHOP WITH CONFIDENCE</p><h1>Game keys in three easy steps.</h1><p>Everything you need for a quick, secure digital purchase.</p><div className="steps"><div><b>01</b><h2>Choose a game</h2><span>Use search and filters to find the right platform and region.</span></div><div><b>02</b><h2>Checkout securely</h2><span>Pay safely through our protected checkout experience.</span></div><div><b>03</b><h2>Play instantly</h2><span>Your digital key is ready as soon as your payment is complete.</span></div></div></main> }
function EmptyPage({ title, text, onNavigate }: { title: string; text: string; onNavigate: () => void }) { return <div className="empty-page"><h2>{title}</h2><p>{text}</p><button className="primary-button" type="button" onClick={onNavigate}>Browse all games</button></div> }
function GameCard({ game, index, openGame }: { game: Game; index: number; openGame: (game: Game) => void }) { return <article className="market-card" onClick={() => openGame(game)} onKeyDown={(event) => event.key === 'Enter' && openGame(game)} role="button" tabIndex={0}><div className={`game-cover ${gameColors[index % gameColors.length]}`}><span>{game.platform}</span><strong>{game.title.split(' ').slice(0, 2).join(' ')}</strong><small>{game.genre}</small><i>e</i></div><div className="card-body"><div className="card-meta"><span>{game.region} · {game.genre}</span><span>★ {game.rating.toFixed(1)}</span></div><h3>{game.title}</h3><div className="card-footer"><div><small>from</small><strong>€{game.price.toFixed(2)}</strong></div><button type="button" aria-label={`View ${game.title}`}>→</button></div></div></article> }
function GameDetails({ game, onBack }: { game: Game; onBack: () => void }) { return <main className="game-details"><button className="back-button" type="button" onClick={onBack}>← Back to games</button><div className="detail-layout"><div><div className="detail-art"><div className="detail-art-glow" /><span>{game.platform}</span><strong>{game.title.split(' ').slice(0, 2).join(' ')}<br /><em>{game.title.split(' ').slice(2).join(' ')}</em></strong><small>{game.genre} · {game.region} digital edition</small></div><div className="detail-info"><span className="detail-pill">Digital key</span><span className="detail-pill">Instant delivery</span><span className="detail-pill">{game.region} region</span></div></div><section className="purchase-panel"><p className="kicker">DIGITAL EDITION</p><h1>{game.title}</h1><div className="detail-rating"><span>★ {game.rating.toFixed(1)}</span><span>·</span><span>{game.genre}</span><span>·</span><span>{game.platform}</span></div><p className="detail-description">Get your game key instantly and start playing today. This digital edition is delivered directly after checkout and is ready to activate on your selected platform.</p><div className="region-select"><span>Region</span><strong>{game.region} <span>⌄</span></strong></div><div className="purchase-price"><div><small>Starting from</small><strong>€{game.price.toFixed(2)}</strong><span className="price-note">Best price from trusted sellers</span></div><button className="buy-button" type="button">Buy now <span>→</span></button></div><p className="secure-note">✓ Secure payment · Instant key delivery · {game.available_keys} keys available</p></section></div><section className="detail-features"><div><strong>How you receive it</strong><span>Your key appears instantly after payment.</span></div><div><strong>Activation platform</strong><span>{game.platform} digital activation.</span></div><div><strong>Need help?</strong><span>Our support team is here for you.</span></div></section></main> }
function GameInformation({ game }: { game: Game }) {
  const reviews: Array<{ name: string; rating: number; text: string }> = []
  const requirements = game.platform === 'PC' ? [
    ['OS', 'Windows 10 64-bit'],
    ['Processor', 'Intel Core i5 or AMD Ryzen 5'],
    ['Memory', '8 GB RAM'],
    ['Graphics', 'NVIDIA GTX 1060 or AMD RX 580'],
    ['Storage', '50 GB available space'],
  ] : []
  return <main className="game-information"><section className="about-game-section"><div className="section-heading"><div><p className="kicker">ABOUT THIS GAME</p><h2>{game.title} overview</h2></div><span className="info-badge">{game.genre}</span></div><p>Step into {game.title}, a polished {game.genre.toLowerCase()} experience built for {game.platform} players. Explore its world, master the core mechanics, and enjoy a digital edition delivered instantly to your account.</p><div className="game-facts"><div><small>Platform</small><strong>{game.platform}</strong></div><div><small>Region</small><strong>{game.region}</strong></div><div><small>Edition</small><strong>Digital key</strong></div></div>{requirements.length > 0 && <div className="requirements"><h3>PC system requirements</h3><div className="requirements-grid">{requirements.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div></div>}</section><section className="reviews-section"><div className="section-heading"><div><p className="kicker">PLAYER FEEDBACK</p><h2>Reviews</h2></div><span className="review-score">★ {game.rating.toFixed(1)} <small>out of 5</small></span></div><div className="reviews-layout"><div className="rating-summary"><strong>{game.rating.toFixed(1)}</strong><span>★★★★★</span><small>{reviews.length * 37 + 24} verified ratings</small><div className="rating-bars">{[5, 4, 3, 2, 1].map((stars, index) => <div key={stars}><span>{stars}★</span><i><b style={{ width: `${[78, 16, 4, 1, 1][index]}%` }} /></i></div>)}</div></div><div className="review-list">{reviews.map((review) => <article className="review-card" key={review.name}><div><strong>{review.name}</strong><span>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span></div><p>{review.text}</p><small>Verified purchase</small></article>)}</div></div></section></main>
}

function GameInformationLive({ game, customer, onNavigate }: { game: Game; customer: Customer | null; onNavigate: (path: string) => void }) {
  const [reviews, setReviews] = useState<GameReview[]>([])
  const [rating, setRating] = useState('5')
  const [text, setText] = useState('')
  const [password, setPassword] = useState('')
  const [loadingReviews, setLoadingReviews] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  useEffect(() => { setLoadingReviews(true); fetch(apiUrl(`/games/${game.id}/reviews`)).then((response) => response.ok ? response.json() as Promise<GameReview[]> : Promise.reject(new Error('reviews unavailable'))).then(setReviews).catch(() => setReviews([])).finally(() => setLoadingReviews(false)) }, [game.id])
  const average = reviews.length ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length : game.rating
  const ratingCounts = [5, 4, 3, 2, 1].map((stars) => reviews.filter((review) => review.rating === stars).length)
  const requirements = game.platform === 'PC' ? [['OS', 'Windows 10 64-bit'], ['Processor', 'Intel Core i5 or AMD Ryzen 5'], ['Memory', '8 GB RAM'], ['Graphics', 'NVIDIA GTX 1060 or AMD RX 580'], ['Storage', '50 GB available space']] : []
  const submitReview = async (event: FormEvent) => { event.preventDefault(); if (!customer) { onNavigate('/account'); return }; setError(''); setMessage(''); setSubmitting(true); const response = await fetch(apiUrl(`/games/${game.id}/reviews`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password, rating: Number(rating), text }) }); if (!response.ok) { setError(await response.text()); setSubmitting(false); return }; const review = await response.json() as GameReview; setReviews((current) => [review, ...current]); setText(''); setPassword(''); setMessage('Your review was added.'); setSubmitting(false) }
  return <main className="game-information"><section className="about-game-section"><div className="section-heading"><div><p className="kicker">ABOUT THIS GAME</p><h2>{game.title} overview</h2></div><span className="info-badge">{game.genre}</span></div><p>Explore {game.title}, a {game.genre.toLowerCase()} experience built for {game.platform} players. Compare editions above, then activate your selected digital key after checkout.</p><div className="game-facts"><div><small>Platform</small><strong>{game.platform}</strong></div><div><small>Region</small><strong>{game.region}</strong></div><div><small>Edition</small><strong>Digital key</strong></div></div>{requirements.length > 0 && <div className="requirements"><h3>PC system requirements</h3><div className="requirements-grid">{requirements.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div></div>}</section><section className="reviews-section"><div className="section-heading"><div><p className="kicker">PLAYER FEEDBACK</p><h2>Reviews</h2></div><span className="review-score">★ {average.toFixed(1)} <small>out of 5</small></span></div><div className="reviews-layout"><div className="rating-summary"><strong>{average.toFixed(1)}</strong><span>★★★★★</span><small>{reviews.length ? `${reviews.length} written reviews` : 'No written reviews yet'}</small><div className="rating-bars">{[5, 4, 3, 2, 1].map((stars, index) => <div key={stars}><span>{stars}★</span><i><b style={{ width: `${reviews.length ? ratingCounts[index] / Math.max(...ratingCounts, 1) * 100 : 0}%` }} /></i></div>)}</div></div><div className="review-list">{loadingReviews ? <p>Loading reviews...</p> : reviews.length ? reviews.map((review) => <article className="review-card" key={review.review_id}><div><strong>{review.username}</strong><span>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span></div><p>{review.text}</p><small>{new Date(review.created_at).toLocaleDateString()}</small></article>) : <p className="empty-review-state">Be the first to review this game.</p>}</div></div><form className="review-form" onSubmit={submitReview}><h3>Write a review</h3>{customer ? <><div className="review-form-fields"><label>Rating<select value={rating} onChange={(event) => setRating(event.target.value)}><option value="5">5 - Excellent</option><option value="4">4 - Great</option><option value="3">3 - Good</option><option value="2">2 - Fair</option><option value="1">1 - Poor</option></select></label><label>Current password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label></div><label>Your review<textarea required minLength={10} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Share your experience with this game and seller..." /></label><button className="buy-button" type="submit" disabled={submitting}>{submitting ? 'Posting...' : 'Post review'}</button></> : <button className="secondary-button" type="button" onClick={() => onNavigate('/account')}>Log in to write a review</button>}{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}</form></section></main>
}

function PurchaseDetails({ game, onBack, onBuy }: { game: Game; onBack: () => void; onBuy: (offer: GameOffer) => void }) {
  const [offers, setOffers] = useState<GameOffer[]>([])
  const [selectedOffer, setSelectedOffer] = useState<GameOffer | null>(null)
  const [loadingOffers, setLoadingOffers] = useState(true)
  useEffect(() => {
    fetch(apiUrl(`/games/${game.id}/offers`)).then((response) => response.ok ? response.json() as Promise<GameOffer[]> : Promise.reject(new Error('offers unavailable')))
      .then((loaded) => { setOffers(loaded); setSelectedOffer(loaded[0] ?? null) }).catch(() => setOffers([])).finally(() => setLoadingOffers(false))
  }, [game.id])
  const fallbackOffer: GameOffer = { offer_id: 0, game_id: game.id, seller_name: 'Marketplace', platform: game.platform, region: game.region, price: game.price, seller_rating: game.rating, delivery: 'Instant delivery' }
  const activeOffer = selectedOffer ?? offers[0] ?? fallbackOffer
  return <main className="game-details"><button className="back-button" type="button" onClick={onBack}>Back to games</button><div className="detail-layout"><div><div className="detail-art"><div className="detail-art-glow" /><span>{activeOffer.platform}</span><strong>{game.title}</strong><small>{game.genre} · {activeOffer.region} digital edition</small></div><div className="detail-info"><span className="detail-pill">Digital key</span><span className="detail-pill">Instant delivery</span><span className="detail-pill">{activeOffer.region} region</span></div></div><section className="purchase-panel"><p className="kicker">COMPARE SELLERS</p><h1>{game.title}</h1><div className="detail-rating"><span>★ {game.rating.toFixed(1)}</span><span>·</span><span>{game.genre}</span><span>·</span><span>{activeOffer.platform}</span></div><p className="detail-description">Choose the seller that fits you best. Compare price, seller rating, platform, region, and delivery before adding the digital key to your cart.</p><div className="seller-offers"><div className="seller-offers-heading"><strong>{loadingOffers ? 'Loading sellers...' : `${offers.length || 1} seller offers`}</strong><span>Sorted by price</span></div>{offers.length > 0 ? offers.map((offer) => <button className={`seller-offer ${activeOffer.offer_id === offer.offer_id ? 'seller-offer-selected' : ''}`} type="button" key={offer.offer_id} onClick={() => setSelectedOffer(offer)}><span><strong>{offer.seller_name}</strong><small>★ {offer.seller_rating.toFixed(1)} · {offer.delivery}</small></span><b>€{offer.price.toFixed(2)}</b></button>) : <div className="seller-offer seller-offer-selected"><span><strong>{fallbackOffer.seller_name}</strong><small>★ {fallbackOffer.seller_rating.toFixed(1)} · {fallbackOffer.delivery}</small></span><b>€{fallbackOffer.price.toFixed(2)}</b></div>}</div><div className="purchase-price"><div><small>Selected seller</small><strong>€{activeOffer.price.toFixed(2)}</strong><span className="price-note">{activeOffer.seller_name} · {activeOffer.platform} · {activeOffer.region}</span></div><button className="buy-button" type="button" onClick={() => onBuy(activeOffer)}>Add to cart <span>→</span></button></div><p className="secure-note">✓ Secure payment · Instant key delivery · {game.available_keys} seller keys available</p></section></div></main>
}
function CartPage({ cart, removeFromCart, onNavigate, goToCheckout }: { cart: Game[]; removeFromCart: (id: number) => void; onNavigate: (path: string) => void; goToCheckout: () => void }) {
  const total = cart.reduce((sum, game) => sum + game.price, 0)
  return <main className="checkout-page"><div className="page-heading"><p className="kicker">YOUR COLLECTION</p><h1>Your cart</h1><p>Review your digital keys before secure checkout.</p></div>{cart.length === 0 ? <EmptyPage title="Your cart is empty" text="Add a game to your cart to continue." onNavigate={() => onNavigate('/games')} /> : <div className="cart-layout"><section className="cart-items">{cart.map((game) => <article className="cart-item" key={game.id}><div className={`cart-thumb ${gameColors[game.id % gameColors.length]}`}>{game.title}</div><div><h2>{game.title}</h2><p>{game.seller_name ?? 'Marketplace'} · {game.platform} · {game.region} · Instant delivery</p><button type="button" onClick={() => removeFromCart(game.id)}>Remove</button></div><strong>€{game.price.toFixed(2)}</strong></article>)}</section><aside className="order-summary"><h2>Order summary</h2><div><span>Subtotal</span><strong>€{total.toFixed(2)}</strong></div><div><span>Service fee</span><strong>€0.00</strong></div><hr /><div className="summary-total"><span>Total</span><strong>€{total.toFixed(2)}</strong></div><button className="buy-button" type="button" onClick={goToCheckout}>Continue to checkout →</button></aside></div>}</main>
}

function AccountPage({ customer, onAuthenticated }: { customer: Customer | null; onAuthenticated: (customer: Customer) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('register')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    const response = await fetch(apiUrl(`/auth/${mode}`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, email, password, birth_date: birthDate, phone_number: phone }) })
    if (!response.ok) { setError(await response.text()); return }
    onAuthenticated(await response.json() as Customer)
  }
  if (customer) return <main className="account-page"><div className="account-card"><p className="kicker">ACCOUNT READY</p><h1>Welcome back, {customer.username}</h1><p>You are signed in and can continue to payment.</p></div></main>
  return <main className="account-page"><form className="account-card" onSubmit={submit}><p className="kicker">CHECKOUT ACCESS</p><h1>{mode === 'register' ? 'Create your account' : 'Log in to continue'}</h1><p>{mode === 'register' ? 'Create an account before buying your game.' : 'Sign in to continue to secure payment.'}</p>{mode === 'register' && <><label>Username<input required minLength={2} value={username} onChange={(event) => setUsername(event.target.value)} /></label><label>Birth date<input required type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label><label>Phone number<input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label></>}<label>Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input required minLength={6} type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">{mode === 'register' ? 'Create account' : 'Log in'} →</button><button className="switch-auth" type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError('') }}>{mode === 'register' ? 'Already have an account? Log in' : 'Need an account? Create one'}</button></form></main>
}

function CheckoutFlowConfirmed({ cart, customer, onBack, onComplete }: { cart: Game[]; customer: Customer; onBack: () => void; onComplete: () => void }) {
  const [expiry, setExpiry] = useState('')
  const [confirmed, setConfirmed] = useState<Record<number, boolean>>({})
  const [order, setOrder] = useState<Order | null>(null)
  const [error, setError] = useState('')
  const total = cart.reduce((sum, game) => sum + game.price, 0)
  const allConfirmed = cart.length > 0 && cart.every((game) => confirmed[game.id])
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('')
    if (!allConfirmed) { setError('Confirm the platform and region for every game before paying.'); return }
    const response = await fetch(apiUrl('/orders'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, items: cart.map((game) => ({ game_id: game.id, offer_id: game.offer_id, platform: game.platform, region: game.region })) }) })
    if (!response.ok) { setError(await response.text()); return }
    setOrder(await response.json() as Order)
  }
  if (order) return <main className="checkout-page"><div className="confirmation-card"><p className="kicker">PAYMENT COMPLETE</p><h1>Thanks, {customer.username}!</h1><p>Your order #{order.order_id} is confirmed. Verify your identity before revealing each key.</p><div className="purchased-items">{order.items.map((item) => <KeyReveal key={item.order_item_id} item={item} customer={customer} />)}</div><button className="secondary-button" type="button" onClick={onComplete}>Continue shopping</button></div></main>
  return <main className="checkout-page"><button className="back-button" type="button" onClick={onBack}>Back to cart</button><div className="payment-layout"><form className="payment-card" onSubmit={submit}><p className="kicker">SECURE PAYMENT</p><h1>Checkout</h1><p>Signed in as {customer.email}. Your account is already verified for this purchase.</p><div className="checkout-confirmations"><h2>Confirm your editions</h2>{cart.map((game) => <label className="edition-confirmation" key={game.id}><input type="checkbox" checked={Boolean(confirmed[game.id])} onChange={(event) => setConfirmed((current) => ({ ...current, [game.id]: event.target.checked }))} /><span><strong>{game.title}</strong><small>Platform: {game.platform} · Region: {game.region}</small></span></label>)}</div><label>Cardholder name<input required autoComplete="cc-name" /></label><label>Card number<input required inputMode="numeric" autoComplete="cc-number" minLength={12} maxLength={19} placeholder="1234 5678 9012 3456" /></label><div className="payment-fields"><label>Expiration date<input required type="month" autoComplete="cc-exp" value={expiry} onChange={(event) => setExpiry(event.target.value)} min={new Date().toISOString().slice(0, 7)} /></label><label>CVC<input required minLength={3} maxLength={4} inputMode="numeric" autoComplete="cc-csc" /></label></div>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">Pay €{total.toFixed(2)} →</button></form><aside className="order-summary"><h2>Order summary</h2>{cart.map((game) => <div key={game.id}><span>{game.title}</span><strong>€{game.price.toFixed(2)}</strong></div>)}<hr /><div className="summary-total"><span>Total</span><strong>€{total.toFixed(2)}</strong></div></aside></div></main>
}

function CheckoutFlow({ cart, customer, onBack, onComplete }: { cart: Game[]; customer: Customer; onBack: () => void; onComplete: () => void }) {
  const [expiry, setExpiry] = useState('')
  const [password, setPassword] = useState('')
  const [order, setOrder] = useState<Order | null>(null)
  const [error, setError] = useState('')
  const total = cart.reduce((sum, game) => sum + game.price, 0)
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('')
    const response = await fetch(apiUrl('/orders'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password, items: cart.map((game) => ({ game_id: game.id, platform: game.platform, region: game.region })) }) })
    if (!response.ok) { setError(await response.text()); return }
    setOrder(await response.json() as Order)
  }
  if (order) return <main className="checkout-page"><div className="confirmation-card"><p className="kicker">PAYMENT COMPLETE</p><h1>Thanks, {customer.username}!</h1><p>Your order #{order.order_id} is confirmed. Verify the platform and region before revealing each key.</p><div className="purchased-items">{order.items.map((item) => <KeyReveal key={item.order_item_id} item={item} customer={customer} />)}</div><button className="secondary-button" type="button" onClick={onComplete}>Continue shopping</button></div></main>
  return <main className="checkout-page"><button className="back-button" type="button" onClick={onBack}>← Back to cart</button><div className="payment-layout"><form className="payment-card" onSubmit={submit}><p className="kicker">SECURE PAYMENT</p><h1>Checkout</h1><p>Signed in as {customer.email}. Confirm your password to authorize this purchase.</p><label>Cardholder name<input required autoComplete="cc-name" /></label><label>Card number<input required inputMode="numeric" autoComplete="cc-number" minLength={12} maxLength={19} placeholder="1234 5678 9012 3456" /></label><div className="payment-fields"><label>Expiration date<input required type="month" autoComplete="cc-exp" value={expiry} onChange={(event) => setExpiry(event.target.value)} min={new Date().toISOString().slice(0, 7)} /></label><label>CVC<input required minLength={3} maxLength={4} inputMode="numeric" autoComplete="cc-csc" /></label></div><label>Account password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">Pay €{total.toFixed(2)} →</button></form><aside className="order-summary"><h2>Order summary</h2>{cart.map((game) => <div key={game.id}><span>{game.title}</span><strong>€{game.price.toFixed(2)}</strong></div>)}<hr /><div className="summary-total"><span>Total</span><strong>€{total.toFixed(2)}</strong></div></aside></div></main>
}

function KeyReveal({ item, customer }: { item: OrderItem; customer: Customer }) {
  const [password, setPassword] = useState(''); const [platform, setPlatform] = useState(''); const [region, setRegion] = useState(''); const [key, setKey] = useState(''); const [error, setError] = useState('')
  const reveal = async (event: FormEvent) => { event.preventDefault(); setError(''); const response = await fetch(apiUrl('/orders/reveal-key'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password, order_item_id: item.order_item_id, platform, region }) }); if (!response.ok) { setError(await response.text()); return }; setKey((await response.json() as { key: string }).key) }
  return <form className="key-reveal" onSubmit={reveal}><div><strong>{item.title}</strong><span>{item.platform} · {item.region} · €{item.price.toFixed(2)}</span></div>{key ? <code>{key}</code> : <><label>Confirm platform<select required value={platform} onChange={(event) => setPlatform(event.target.value)}><option value="">Select platform</option><option>{item.platform}</option></select></label><label>Confirm region<select required value={region} onChange={(event) => setRegion(event.target.value)}><option value="">Select region</option><option>{item.region}</option></select></label><label>Verify password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="buy-button" type="submit">Reveal key</button>{error && <p className="form-error">{error}</p>}</>}</form>
}

function CheckoutPage({ cart, customer, onBack, onComplete }: { cart: Game[]; customer: Customer; onBack: () => void; onComplete: () => void }) {
  const [paid, setPaid] = useState(false)
  const [expiry, setExpiry] = useState('')
  const total = cart.reduce((sum, game) => sum + game.price, 0)
  if (paid) return <main className="account-page"><div className="account-card"><p className="kicker">PAYMENT COMPLETE</p><h1>Thanks, {customer.username}!</h1><p>Your game keys are ready in your account.</p><button className="buy-button" type="button" onClick={onComplete}>Continue shopping →</button></div></main>
  return <main className="checkout-page"><button className="back-button" type="button" onClick={onBack}>← Back to cart</button><div className="payment-layout"><form className="payment-card" onSubmit={(event) => { event.preventDefault(); setPaid(true) }}><p className="kicker">SECURE PAYMENT</p><h1>Checkout</h1><p>Signed in as {customer.email}</p><label>Cardholder name<input required autoComplete="cc-name" /></label><label>Card number<input required inputMode="numeric" autoComplete="cc-number" minLength={12} maxLength={19} placeholder="1234 5678 9012 3456" /></label><div className="payment-fields"><label>Expiration date<input required type="month" autoComplete="cc-exp" value={expiry} onChange={(event) => setExpiry(event.target.value)} min={new Date().toISOString().slice(0, 7)} /></label><label>CVC<input required minLength={3} maxLength={4} inputMode="numeric" autoComplete="cc-csc" /></label></div><button className="buy-button" type="submit">Pay €{total.toFixed(2)} →</button></form><aside className="order-summary"><h2>Order summary</h2>{cart.map((game) => <div key={game.id}><span>{game.title}</span><strong>€{game.price.toFixed(2)}</strong></div>)}<hr /><div className="summary-total"><span>Total</span><strong>€{total.toFixed(2)}</strong></div></aside></div></main>
}

function ProfilePageOrders({ customer, onCustomerChange, onNavigate }: { customer: Customer; onCustomerChange: (customer: Customer) => void; onNavigate: (path: string) => void }) {
  const [verified, setVerified] = useState(false)
  const [password, setPassword] = useState('')
  const [activeTab, setActiveTab] = useState<'account' | 'orders'>('account')
  const [birthDate, setBirthDate] = useState(customer.birth_date ?? '')
  const [phone, setPhone] = useState(customer.phone_number ?? '')
  const [orders, setOrders] = useState<Order[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const verify = async (event: FormEvent) => { event.preventDefault(); setError(''); const response = await fetch(apiUrl('/orders/history'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password }) }); if (!response.ok) { setError(await response.text()); return }; setOrders(await response.json() as Order[]); setVerified(true) }
  const update = async (event: FormEvent) => { event.preventDefault(); setError(''); setMessage(''); const response = await fetch(apiUrl('/profile/update'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, current_password: password, birth_date: birthDate, phone_number: phone }) }); if (!response.ok) { setError(await response.text()); return }; onCustomerChange(await response.json() as Customer); setMessage('Profile updated successfully.') }
  if (!verified) return <main className="profile-page"><form className="account-card" onSubmit={verify}><p className="kicker">PRIVATE PROFILE</p><h1>Verify your identity</h1><p>Enter your current password to access profile details and order history.</p><label>Current password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">Verify identity →</button></form></main>
  return <main className="profile-page"><div className="profile-tabs" role="tablist" aria-label="Profile sections"><button className={activeTab === 'account' ? 'profile-tab profile-tab-active' : 'profile-tab'} type="button" onClick={() => setActiveTab('account')}>Account details</button><button className={activeTab === 'orders' ? 'profile-tab profile-tab-active' : 'profile-tab'} type="button" onClick={() => setActiveTab('orders')}>Order history</button></div>{activeTab === 'account' && <form className="account-card profile-tab-panel" onSubmit={update}><p className="kicker">ACCOUNT SETTINGS</p><h1>Your profile</h1><div className="locked-field"><span>Username</span><strong>{customer.username}</strong><small>Username cannot be changed.</small></div><div className="locked-field"><span>Email</span><strong>{customer.email}</strong><button className="secondary-button" type="button" onClick={() => onNavigate('/change-email')}>Change email</button></div><label>Birth date <span className="optional-label">(optional)</span><input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label><label>Phone number <span className="optional-label">(optional)</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label><p className="security-note">Identity verified for this profile session.</p>{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}<button className="buy-button" type="submit">Save changes</button><button className="secondary-button password-link" type="button" onClick={() => onNavigate('/change-password')}>Change password</button></form>}{activeTab === 'orders' && <section className="history-card profile-tab-panel"><p className="kicker">PURCHASE HISTORY</p><h1>Your orders</h1><p>Reveal keys directly from the order they belong to.</p>{orders.length === 0 ? <p>No orders yet.</p> : orders.map((order) => <article className="history-order" key={order.order_id}><strong>Order #{order.order_id}</strong><small>{new Date(order.created_at).toLocaleString()}</small>{order.items.map((item) => <div className="history-order-item" key={item.order_item_id}><div><span>{item.title} · {item.platform} · {item.region}</span></div><KeyReveal item={item} customer={customer} /></div>)}</article>)}</section>}</main>
}

function ProfilePageTabs({ customer, onCustomerChange, onNavigate }: { customer: Customer; onCustomerChange: (customer: Customer) => void; onNavigate: (path: string) => void }) {
  const [verified, setVerified] = useState(false)
  const [password, setPassword] = useState('')
  const [activeTab, setActiveTab] = useState<'account' | 'orders' | 'keys'>('account')
  const [birthDate, setBirthDate] = useState(customer.birth_date ?? '')
  const [phone, setPhone] = useState(customer.phone_number ?? '')
  const [orders, setOrders] = useState<Order[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const verify = async (event: FormEvent) => { event.preventDefault(); setError(''); const response = await fetch(apiUrl('/orders/history'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password }) }); if (!response.ok) { setError(await response.text()); return }; setOrders(await response.json() as Order[]); setVerified(true) }
  const update = async (event: FormEvent) => { event.preventDefault(); setError(''); setMessage(''); const response = await fetch(apiUrl('/profile/update'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, current_password: password, birth_date: birthDate, phone_number: phone }) }); if (!response.ok) { setError(await response.text()); return }; onCustomerChange(await response.json() as Customer); setMessage('Profile updated successfully.') }
  if (!verified) return <main className="profile-page"><form className="account-card" onSubmit={verify}><p className="kicker">PRIVATE PROFILE</p><h1>Verify your identity</h1><p>Enter your current password to access profile details, orders, and game keys.</p><label>Current password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">Verify identity →</button></form></main>
  return <main className="profile-page"><div className="profile-tabs" role="tablist" aria-label="Profile sections"><button className={activeTab === 'account' ? 'profile-tab profile-tab-active' : 'profile-tab'} type="button" onClick={() => setActiveTab('account')}>Account details</button><button className={activeTab === 'orders' ? 'profile-tab profile-tab-active' : 'profile-tab'} type="button" onClick={() => setActiveTab('orders')}>Order history</button><button className={activeTab === 'keys' ? 'profile-tab profile-tab-active' : 'profile-tab'} type="button" onClick={() => setActiveTab('keys')}>Game keys</button></div>{activeTab === 'account' && <form className="account-card profile-tab-panel" onSubmit={update}><p className="kicker">ACCOUNT SETTINGS</p><h1>Your profile</h1><div className="locked-field"><span>Username</span><strong>{customer.username}</strong><small>Username cannot be changed.</small></div><div className="locked-field"><span>Email</span><strong>{customer.email}</strong><button className="secondary-button" type="button" onClick={() => onNavigate('/change-email')}>Change email</button></div><label>Birth date <span className="optional-label">(optional)</span><input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label><label>Phone number <span className="optional-label">(optional)</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label><p className="security-note">Identity verified for this profile session.</p>{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}<button className="buy-button" type="submit">Save changes</button><button className="secondary-button password-link" type="button" onClick={() => onNavigate('/change-password')}>Change password</button></form>}{activeTab === 'orders' && <section className="history-card profile-tab-panel"><p className="kicker">PURCHASE HISTORY</p><h1>Your orders</h1>{orders.length === 0 ? <p>No orders yet.</p> : orders.map((order) => <article className="history-order" key={order.order_id}><strong>Order #{order.order_id}</strong><small>{new Date(order.created_at).toLocaleString()}</small>{order.items.map((item) => <div key={item.order_item_id}><span>{item.title} · {item.platform} · {item.region}</span><em>Key available in Game keys</em></div>)}</article>)}</section>}{activeTab === 'keys' && <section className="history-card profile-tab-panel"><p className="kicker">DIGITAL LIBRARY</p><h1>Your game keys</h1><p>Verify each key again before revealing it.</p>{orders.length === 0 ? <p>No purchased keys yet.</p> : <div className="purchased-items">{orders.flatMap((order) => order.items.map((item) => <div key={item.order_item_id}><small className="key-order-label">Order #{order.order_id} · {new Date(order.created_at).toLocaleDateString()}</small><KeyReveal item={item} customer={customer} /></div>))}</div>}</section>}</main>
}

function ProfilePage({ customer, onCustomerChange, onNavigate }: { customer: Customer; onCustomerChange: (customer: Customer) => void; onNavigate: (path: string) => void }) {
  const [verified, setVerified] = useState(false); const [password, setPassword] = useState(''); const [username, setUsername] = useState(customer.username); const [email, setEmail] = useState(customer.email); const [birthDate, setBirthDate] = useState(customer.birth_date ?? ''); const [phone, setPhone] = useState(customer.phone_number ?? ''); const [orders, setOrders] = useState<Order[]>([]); const [error, setError] = useState(''); const [message, setMessage] = useState('')
  const verify = async (event: FormEvent) => { event.preventDefault(); setError(''); const response = await fetch(apiUrl('/orders/history'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, password }) }); if (!response.ok) { setError(await response.text()); return }; setOrders(await response.json() as Order[]); setVerified(true) }
  const update = async (event: FormEvent) => { event.preventDefault(); setError(''); setMessage(''); const response = await fetch(apiUrl('/profile/update'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, current_password: password, birth_date: birthDate, phone_number: phone }) }); if (!response.ok) { setError(await response.text()); return }; onCustomerChange(await response.json() as Customer); setMessage('Profile updated successfully.') }
  if (!verified) return <main className="profile-page"><form className="account-card" onSubmit={verify}><p className="kicker">PRIVATE PROFILE</p><h1>Verify your identity</h1><p>Enter your current password to access profile details and order history.</p><label>Current password<input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}<button className="buy-button" type="submit">Verify identity →</button></form></main>
  return <main className="profile-page"><div className="profile-grid"><form className="account-card" onSubmit={update}><p className="kicker">ACCOUNT SETTINGS</p><h1>Your profile</h1><div className="locked-field"><span>Username</span><strong>{username}</strong><small>Username cannot be changed.</small></div><div className="locked-field"><span>Email</span><strong>{email}</strong><button className="secondary-button" type="button" onClick={() => onNavigate('/change-email')}>Change email</button></div><label>Birth date <span className="optional-label">(optional)</span><input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label><label>Phone number <span className="optional-label">(optional)</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label><p className="security-note">Changes require your verified current password.</p>{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}<button className="buy-button" type="submit">Save changes</button><button className="secondary-button password-link" type="button" onClick={() => onNavigate('/change-password')}>Change password</button></form><section className="history-card"><p className="kicker">PURCHASE HISTORY</p><h2>Your orders</h2>{orders.length === 0 ? <p>No orders yet.</p> : orders.map((order) => <article className="history-order" key={order.order_id}><strong>Order #{order.order_id}</strong><small>{new Date(order.created_at).toLocaleString()}</small>{order.items.map((item) => <div key={item.order_item_id}><span>{item.title} · {item.platform} · {item.region}</span><em>Key protected</em></div>)}</article>)}</section></div></main>
}

function ChangeEmailPage({ customer, onCustomerChange, onBack }: { customer: Customer; onCustomerChange: (customer: Customer) => void; onBack: () => void }) {
  const [currentPassword, setCurrentPassword] = useState(''); const [email, setEmail] = useState(customer.email); const [error, setError] = useState(''); const [message, setMessage] = useState('')
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(''); setMessage(''); const response = await fetch(apiUrl('/profile/email'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, current_password: currentPassword, email }) }); if (!response.ok) { setError(await response.text()); return }; onCustomerChange(await response.json() as Customer); setCurrentPassword(''); setMessage('Email updated successfully.') }
  return <main className="profile-page"><button className="back-button" type="button" onClick={onBack}>Back to profile</button><form className="account-card password-card" onSubmit={submit}><p className="kicker">ACCOUNT SECURITY</p><h1>Change email</h1><p>Verify your current password before changing the email address.</p><label>New email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Current password<input required type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}<button className="buy-button" type="submit">Update email</button></form></main>
}

function ChangePasswordPage({ customer, onBack }: { customer: Customer; onBack: () => void }) {
  const [currentPassword, setCurrentPassword] = useState(''); const [newPassword, setNewPassword] = useState(''); const [confirmPassword, setConfirmPassword] = useState(''); const [error, setError] = useState(''); const [message, setMessage] = useState('')
  const submit = async (event: FormEvent) => { event.preventDefault(); setError(''); setMessage(''); if (newPassword !== confirmPassword) { setError('New passwords do not match.'); return }; const response = await fetch(apiUrl('/profile/password'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customer.customer_id, current_password: currentPassword, new_password: newPassword }) }); if (!response.ok) { setError(await response.text()); return }; setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setMessage('Password updated successfully.') }
  return <main className="profile-page"><button className="back-button" type="button" onClick={onBack}>Back to profile</button><form className="account-card password-card" onSubmit={submit}><p className="kicker">ACCOUNT SECURITY</p><h1>Change password</h1><p>Verify your current password before choosing a new one.</p><label>Current password<input required type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label><label>New password<input required minLength={6} type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label><label>Confirm new password<input required minLength={6} type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{error && <p className="form-error">{error}</p>}{message && <p className="success-message">{message}</p>}<button className="buy-button" type="submit">Update password</button></form></main>
}

function CartBar({ count, onNavigate }: { count: number; onNavigate: (path: string) => void }) { return <div className="cart-bar"><span>{count ? `${count} game${count === 1 ? '' : 's'} in your cart` : 'Your cart is empty'}</span><button type="button" onClick={() => onNavigate('/cart')}>Open cart →</button></div> }
function Footer() { return <footer><span className="brand"><span className="brand-mark">e</span><span>eneba</span></span><span>Digital games for every kind of player.</span></footer> }

export default App
