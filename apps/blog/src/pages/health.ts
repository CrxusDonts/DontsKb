import type { APIRoute } from 'astro';
/** 仅确认 Astro 进程仍在运行；Java 就绪状态另有检查接口。 */
export const GET: APIRoute = () => Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
