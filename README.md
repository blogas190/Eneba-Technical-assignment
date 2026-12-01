# Eneba web task

Web application starter with a React/TypeScript frontend and a Go REST backend.

## Project structure

- `frontend/` — Vite + React + TypeScript client
- `backend/` — Go HTTP API
- `CONVERSATIONS.md` — conversation log for this project

## Run locally

### Backend

```powershell
cd backend
go run .
```

The API listens on `http://localhost:8080`.

To connect the API to PostgreSQL, set `DATABASE_URL` before starting it. The backend also loads `backend/.env` for local development, while an explicitly supplied environment variable takes precedence. A database connection saved in a VS Code query extension is separate from the environment of the Go process; copy its connection details into `backend/.env` without committing credentials. See `backend/.env.example`.

The API exposes `GET /api/db/health` to verify the configured PostgreSQL connection.
Set `PORT` when port `8080` is already in use.

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

The frontend listens on the Vite development URL shown in the terminal and proxies `/api` requests to the Go API.

## API

- `GET /api/health` — returns the service status
- `GET /api/db/health` — pings PostgreSQL; returns `503` when `DATABASE_URL` is not configured or unreachable
- `GET /api/customers` — lists customers
- `GET /api/games` — lists games and available key counts
- `GET /api/games/{id}/offers` — lists seller offers for a game, including price, rating, delivery, platform, and region

The frontend homepage uses the game API for its product cards. Selecting a card opens a game detail view with a shareable `?game=<id>` URL, platform/region details, rating, price, key availability, and purchase actions.

Frontend pages include `/games`, `/categories`, `/deals`, and `/how-it-works`. Searching from the header opens `/search?q=...`, where games can be filtered by platform, region, and genre and sorted by relevance, price, or rating.

Search uses normalized token matching across titles, genres, platforms, and regions, with Levenshtein distance for misspellings. A typo shows an explicit “Did you mean?” correction and related game cards that can be opened directly.

The frontend also includes `/cart`, `/account`, and `/checkout`. Buying a game adds it to the cart; checkout requires a registered customer. New accounts are persisted through `POST /api/auth/register` in `customer_info`, and existing customers can sign in through `POST /api/auth/login`.

Account registration requires a username, email, and password. Birth date and phone number are optional. The registration handler assigns the next `customer_id` when working with the existing `customer_info` table.

The payment form uses a browser-native month picker for the card expiration date and prevents selecting an expired month. Once signed in, the header displays the current username and an Account button instead of Log in and Sign up.

The frontend theme uses a dark purple marketplace palette with lime actions and dark controls, inspired by the current Eneba navigation, search, category, and marketplace layout.

The homepage includes separate promotional cards for deals/events, a catalog-driven Top sold games section, and a Best deals section with links into the existing marketplace routes.

The catalog supports the populated `game_info` table and a `game_offers` table with multiple seller offers per game. `GET /api/games/{id}/offers` returns seller, price, rating, delivery, platform, and region details. The game page lets customers compare offers and adds the selected seller offer to the cart.

The profile area is organized into Account details and Order history tabs. Purchased keys are revealed directly inside their order and remain protected by password, platform, and region verification.

Game detail pages include an About this game section with overview and edition facts, PC system requirements for PC games, and a Reviews section with rating summaries and written verified-purchase reviews.

Reviews are stored in the `game_reviews` table. `GET /api/games/{id}/reviews` loads reviews, while authenticated customers can use `POST /api/games/{id}/reviews` with their customer ID, current password, rating, and review text. Each customer can review a game once.

The frontend styling follows more of the current Eneba marketplace structure: compact utility navigation, prominent search, dense product grids, rounded dark-violet cards, lime action controls, and tighter responsive spacing.

## Production deployment

Build the backend and frontend separately:

```powershell
cd backend
go build -trimpath -ldflags="-s -w" -o bin/eneba-api .

cd ../frontend
npm ci
npm run build
```

Run the backend binary with `DATABASE_URL` and `PORT` supplied by the deployment environment. Serve `frontend/dist` from a static host or web server and proxy `/api` requests to the backend. Copy `backend/.env.example` to `backend/.env` only for local development; never deploy or commit the real `.env` file. Database seeding has been archived; production startup only performs the runtime schema migrations required by the application.

### Render

The root `render.yaml` defines a Go web service for the API and a Vite static site for the frontend. Set the API service's `DATABASE_URL` to the production PostgreSQL connection string in Render's environment settings. The API health check uses `/api/db/health`, so Render only considers the service healthy when PostgreSQL is reachable. The frontend service rewrites `/api/*` to `https://eneba-api.onrender.com/api/*` and routes client-side pages to `/index.html`; update the API rewrite destination if Render assigns a different public service URL. Render supplies `PORT` to the Go service, and the backend binds to that value.

For a safe Render deployment:

1. Create a Render PostgreSQL database in the same region as the API.
2. In the `eneba-api` service, set `DATABASE_URL` to the database's **Internal Database URL**. Keep this value in Render Environment settings; do not put it in `render.yaml`, Git, or the frontend.
3. Keep `REQUIRE_DATABASE=true` in the API service. The API will fail its deployment instead of serving a misleading healthy-but-database-disabled instance when the secret is missing.
4. Confirm `/api/health` and `/api/db/health` after deployment. The latter must return `{ "status": "ok" }`.
5. If the API service name or URL changes, update the frontend rewrite destination in `render.yaml`.

The checked-in `backend/.env.example` is only a local-development template. Render injects `DATABASE_URL` and `PORT` at runtime, and the repository `.gitignore` excludes real `.env` files.

The frontend uses `VITE_API_BASE_URL` through `frontend/src/api.ts`. Leave it set to `/api` on Render: the static service forwards that same-origin path to `eneba-api`. Local Vite development also uses `/api`, with `frontend/vite.config.ts` proxying it to `http://localhost:8080`. The optional template is `frontend/.env.example`; do not put database credentials in frontend environment variables.

Signed-in users can open `/profile` to update their account. Birth date and phone number are optional during profile updates and are saved as empty database values when omitted. Username is display-only and cannot be changed. Email changes use a separate `/change-email` page with current-password verification. The username menu reveals a Log out button on hover. Personal profile changes, order history, and game-key reveals require the current password. Password changes use a separate `/change-password` page with current-password verification. Checkout uses the already signed-in account without asking for the password again; the customer confirms the existing platform and region shown for each cart item. Orders are stored in `game_orders` and `game_order_items`, with one `order_history` row per customer/game purchase linking `order_id`, `customer_id`, and `game_id`; keys are only returned after the customer confirms the purchased platform and region. Completed checkout displays the order ID.

## Build verification

```powershell
cd backend
go build ./...

cd ../frontend
npm run build
```
