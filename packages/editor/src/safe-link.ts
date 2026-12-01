import { documentLinkTarget } from './document-link';

const explicitScheme = /^[a-z][a-z\d+.-]*:/i;
const bareHostWithPort = /^[a-z\d.-]+:\d+(?:[/?#]|$)/i;

export function normalizeSafeLink(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || /[\u0000-\u0020\u007f]/.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith('/')) return documentLinkTarget(trimmed) ? trimmed : null;

  const candidate = explicitScheme.test(trimmed) && !bareHostWithPort.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    const protocol = url.protocol.toLocaleLowerCase();
    if (protocol === 'mailto:') {
      return url.pathname.length > 0 && url.pathname.includes('@') ? trimmed : null;
    }
    if ((protocol === 'http:' || protocol === 'https:') && url.hostname.length > 0) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}
