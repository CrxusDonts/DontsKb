// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMermaid } from '../../../../src/features/editor/node-views/mermaid-renderer';
const engine = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }));
vi.mock('mermaid', () => ({ default: engine }));
afterEach(() => {
  engine.render.mockReset();
});
describe('Mermaid measuring lifecycle', () => {
  it('measures in an attached isolated surface and removes it after success', async () => {
    let surface: Element | undefined;
    engine.render.mockImplementation(async (_id, _source, container) => {
      surface = container;
      expect(container.isConnected).toBe(true);
      expect(container.getAttribute('aria-hidden')).toBe('true');
      return { svg: '<svg/>' };
    });
    await expect(renderMermaid('flowchart LR; A-->B')).resolves.toBe('<svg/>');
    expect(surface?.isConnected).toBe(false);
  });
  it('preserves the diagram dimensions for readable native image zoom', async () => {
    engine.render.mockResolvedValue({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 1800 900" />',
    });
    const svg = new DOMParser().parseFromString(
      await renderMermaid('flowchart LR; A-->B'),
      'image/svg+xml',
    ).documentElement;
    expect(svg.getAttribute('width')).toBe('1800');
    expect(svg.getAttribute('height')).toBe('900');
  });
  it('cleans up failed renders so invalid diagrams do not leave error DOM in the page', async () => {
    let surface: Element | undefined;
    engine.render.mockImplementation(async (_id, _source, container) => {
      surface = container;
      container.innerHTML = '<div>error rendering</div>';
      throw new Error('parse failed');
    });
    await expect(renderMermaid('invalid')).rejects.toThrow();
    expect(surface?.isConnected).toBe(false);
    expect(document.body.textContent).not.toContain('error rendering');
  });
  it('rejects oversized input before starting expensive rendering', async () => {
    await expect(renderMermaid('x'.repeat(50_001))).rejects.toThrow('preview limit');
    expect(engine.render).not.toHaveBeenCalled();
  });
});
