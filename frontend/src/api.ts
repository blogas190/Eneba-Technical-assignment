const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim()

// Render serves the frontend and proxies /api/* to the Go service. A relative
// default keeps requests same-origin in production and works with Vite's local
// proxy during development. VITE_API_BASE_URL is optional for another host.
export const apiUrl = (path: string): string => {
  const base = (configuredApiBase || '/api').replace(/\/$/, '')
  return `${base}/${path.replace(/^\//, '')}`
}
