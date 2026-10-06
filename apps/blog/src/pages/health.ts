import type { APIRoute } from 'astro';
import { BlogReadError, blogReader } from '../lib/api';
export const GET: APIRoute = async () => {
  try {
    await blogReader().site();
  } catch (error) {
    if (!(error instanceof BlogReadError && error.status === 404)) throw error;
  }
  return Response.json({ status: 'ready', rendererVersion: 1, release: process.env.APP_RELEASE ?? 'unknown' });
};
