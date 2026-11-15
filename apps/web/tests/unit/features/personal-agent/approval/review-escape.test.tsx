import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { expect, it } from 'vitest';
import { ReviewHost, useReviewHost } from '../../../../../src/features/personal-agent/approval/review-host';

function Content() {
  const host = useReviewHost()!;
  return (
    <>
      <button onClick={() => host.open('p')}>打开审阅</button>
      {host.selected &&
        host.target &&
        createPortal(
          <section aria-label="审阅内容">
            <DropdownMenu>
              <DropdownMenuTrigger>更多操作</DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem>菜单项</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </section>,
          host.target,
        )}
    </>
  );
}
it('Escape dismisses the inner dropdown before the embedded review', async () => {
  render(
    <ReviewHost embedded>
      <Content />
    </ReviewHost>,
  );
  fireEvent.click(screen.getByRole('button', { name: '打开审阅' }));
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  expect(await screen.findByRole('menuitem', { name: '菜单项' })).toBeVisible();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(screen.getByRole('region', { name: '审阅内容' })).toBeInTheDocument();
});
it('ignores Escape while an input method is composing', () => {
  render(
    <ReviewHost embedded>
      <Content />
    </ReviewHost>,
  );
  fireEvent.click(screen.getByRole('button', { name: '打开审阅' }));
  fireEvent.keyDown(window, { key: 'Escape', isComposing: true, keyCode: 229 });
  expect(screen.getByRole('region', { name: '审阅内容' })).toBeInTheDocument();
});
