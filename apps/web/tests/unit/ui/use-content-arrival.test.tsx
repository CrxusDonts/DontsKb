import { cleanup, render } from '@testing-library/react';
import { type ReactNode } from 'react';
import { useContentArrival } from '../../../src/ui/use-content-arrival';

function Surface({ name, children }: { name: string | null; children?: ReactNode }) {
  const ref = useContentArrival(name);
  return <div ref={ref}>{children ?? name}</div>;
}

const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(HTMLElement.prototype, 'animate', original);
  else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  vi.unstubAllGlobals();
});

function trackAnimations() {
  const animate = vi.fn((_frames: Keyframe[]) => ({ cancel: vi.fn(), onfinish: () => {} }));
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate });
  return animate;
}

it('shares a single in-place fade across rapid identity and pending changes', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const animate = trackAnimations();
  const { rerender, container } = render(<Surface name="a" />);
  const first = animate.mock.results[0]!.value;
  clock.mockReturnValue(90);
  for (const name of ['b', null, 'c']) rerender(<Surface name={name} />);
  expect(container).toHaveTextContent('c');
  expect(animate).toHaveBeenCalledTimes(1);
  expect(first.cancel).not.toHaveBeenCalled();
  expect(animate.mock.calls[0]![0]).toEqual([{ opacity: 0.9 }, { opacity: 1 }]);
  first.onfinish();
  clock.mockReturnValue(180);
  rerender(<Surface name="d" />);
  expect(animate).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(400);
  rerender(<Surface name="e" />);
  expect(animate).toHaveBeenCalledTimes(2);
});

it('does not stack an outer and inner arrival, regardless of which starts first', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const animate = trackAnimations();
  const { rerender } = render(
    <Surface name="settings">
      <Surface name="general" />
    </Surface>,
  );
  expect(animate).toHaveBeenCalledTimes(1);
  animate.mock.results[0]!.value.onfinish();
  clock.mockReturnValue(200);
  rerender(<Surface name="library" />);
  rerender(
    <Surface name="library">
      <Surface name="preview" />
    </Surface>,
  );
  expect(animate).toHaveBeenCalledTimes(2);
});

it('settles and releases media subscriptions as soon as reduced motion is enabled', () => {
  const animate = trackAnimations();
  const media = Object.assign(new EventTarget(), { matches: false });
  const remove = vi.spyOn(media, 'removeEventListener');
  vi.stubGlobal('matchMedia', () => media);
  const { rerender, container } = render(<Surface name="a" />);
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledOnce();
  expect(container.querySelector('[data-content-arrival]')).toBeNull();
  rerender(<Surface name="b" />);
  expect(animate).toHaveBeenCalledOnce();
});
