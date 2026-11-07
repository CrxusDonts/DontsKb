import type { APIRoute } from 'astro';
/** Process liveness only; Java readiness and per-site publication availability have separate endpoints. */
export const GET: APIRoute = () => Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
