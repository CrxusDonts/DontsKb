// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { diagramMessage, diagramPng, validateDiagramXml } from '../../../../src/features/diagrams/diagram-protocol';
describe('diagram protocol', () => {
  it('accepts only messages from the exact iframe window and origin', () => {
    const source = window;
    const event = new MessageEvent('message', {
      source,
      origin: 'https://embed.diagrams.net',
      data: '{"event":"init"}',
    });
    expect(diagramMessage(event, source, 'https://embed.diagrams.net')).toEqual({ event: 'init' });
    expect(diagramMessage(event, source, 'https://evil.test')).toBeNull();
    expect(diagramMessage(event, null, 'https://embed.diagrams.net')).toBeNull();
    expect(
      diagramMessage(
        new MessageEvent('message', { source, origin: event.origin, data: '{broken' }),
        source,
        event.origin,
      ),
    ).toBeNull();
  });
  it('rejects entities, malformed and oversized XML', () => {
    expect(validateDiagramXml('<mxGraphModel><root/></mxGraphModel>')).toContain('root');
    for (const xml of [
      '<!DOCTYPE mxfile><mxfile/>',
      '<mxfile>',
      '<svg/>',
      '<mxfile>' + 'x'.repeat(2 * 1024 * 1024) + '</mxfile>',
    ])
      expect(() => validateDiagramXml(xml)).toThrow();
  });
  it('requires PNG MIME and signature', () => {
    expect(() => diagramPng('data:image/png;base64,' + btoa('bad'))).toThrow();
    expect(() => diagramPng('data:image/svg+xml;base64,' + btoa('<svg/>'))).toThrow();
    expect(
      diagramPng(
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      ),
    ).toHaveProperty('type', 'image/png');
  });
});
