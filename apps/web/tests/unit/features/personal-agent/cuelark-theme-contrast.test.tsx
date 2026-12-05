import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ZoomableImage } from '../../../../src/features/media/image-viewer';
import { CodeBlock } from '../../../../src/features/personal-agent/cuelark/code-block';
import { Terminal } from '../../../../src/features/personal-agent/cuelark/terminal';
import { TerminalTab } from '../../../../src/features/personal-agent/workspace/files-terminal-tab';

describe('Light/Dark theme-safe code, terminal, and lightbox contrast', () => {
  it('keeps Cuelark Terminal on an explicit dark console surface (bg-kb-float-bg / text-kb-float-fg)', () => {
    const { container } = render(<Terminal title="stdout" lines={['$ echo ok', '✓ ready', 'plain output']} />);
    const root = container.querySelector('[data-slot="terminal"]');
    expect(root).toHaveClass('bg-kb-float-bg', 'text-kb-float-fg');
    expect(root).not.toHaveClass('bg-kb-code-bg');
    expect(screen.getByText('plain output')).toHaveClass('text-kb-float-fg/90');
  });

  it('aligns Cuelark CodeBlock surface, header, and active wrap pill with theme-adaptive kb-code tokens', () => {
    const { container } = render(<CodeBlock code="const x = 1;" language="ts" filename="demo.ts" />);
    const root = container.querySelector('[data-slot="code-block"]');
    expect(root).toHaveClass('bg-kb-code-bg', 'text-kb-code-fg', 'border-kb-hairline');
    const header = root?.firstElementChild;
    expect(header).toHaveClass('bg-kb-code-head', 'text-kb-code-muted', 'border-kb-hairline');
    expect(screen.getByRole('button', { name: '自动换行' })).toHaveClass(
      'aria-pressed:bg-kb-accent-soft',
      'aria-pressed:text-kb-accent-fg',
    );
  });

  it('uses border-kb-hairline instead of white-alpha borders on theme-adaptive TerminalTab command cards', () => {
    render(
      <TerminalTab
        commands={[
          {
            callId: 'cmd-contrast',
            command: 'ls -la',
            state: 'succeeded',
            exitCode: 0,
            stdout: 'README.md',
            stderr: '',
            durationMs: 120,
          },
        ]}
      />,
    );
    const commandCard = screen.getByText('$ ls -la').closest('.bg-kb-code-head');
    expect(commandCard).not.toBeNull();
    expect(commandCard).toHaveClass('border-kb-hairline');
    expect(commandCard).not.toHaveClass('border-white/10');
  });

  it('uses an explicit dark float surface for the fullscreen ZoomableImage lightbox', () => {
    render(<ZoomableImage src="blob:lightbox-contrast" alt="测试图" onError={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '放大查看：测试图' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('bg-kb-float-bg', 'text-kb-float-fg');
    expect(dialog).not.toHaveClass('bg-kb-code-bg');
    const header = dialog.querySelector('.image-viewer-toolbar');
    expect(header).toHaveClass('bg-kb-float-bg/90', 'text-kb-float-fg');
    const canvas = dialog.querySelector('.image-viewer-canvas');
    expect(canvas).toHaveClass('bg-kb-float-bg');
  });
});
