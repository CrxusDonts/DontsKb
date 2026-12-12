import { render, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { prepareAgentCitations } from '../../../../../src/features/personal-agent/messages/citation-markdown';
import { TaskAnswerMarkdown } from '../../../../../src/features/personal-agent/messages/task-message-citations';

it('renders the original concurrency formula and preserves TeX in copied Markdown', async () => {
  const formula = String.raw`\(1200\ \text{请求/秒} \times \frac{150}{1000}\ \text{秒} = 180\ \text{个请求}\)`;
  const { displayText, copyText } = prepareAgentCitations(
    formula + '，见[设计](dontskb-material:a)。',
    new Map([['a', '设计']]),
  );
  expect(copyText).toBe(formula + '，见设计。');
  const { container } = render(<TaskAnswerMarkdown text={displayText} />);
  await waitFor(() => expect(container.querySelector('mfrac')).not.toBeNull());
  expect(container.querySelector('math')?.textContent).toContain('请求/秒');
  expect(container.querySelector('math')?.textContent).toContain('180');
});

it('renders display math without consuming currency, shell variables, or code examples', async () => {
  const text = [
    '成本 $5 到 $12，变量 $HOME。`\\(x\\)`',
    '',
    '\\[a_{i} * b_{j}\\]',
    '',
    '$$',
    'x^2',
    '$$',
    '',
    '~~~text',
    '$$10$$',
    '~~~',
  ].join('\n');
  const { container } = render(<TaskAnswerMarkdown text={text} />);
  await waitFor(() => expect(container.querySelectorAll('math')).toHaveLength(2));
  expect(container.querySelector('msub')).not.toBeNull();
  expect(container.querySelector('msup')).not.toBeNull();
  expect(container).toHaveTextContent('成本 $5 到 $12，变量 $HOME。');
  expect(Array.from(container.querySelectorAll('code'), el => el.textContent)).toEqual(['\\(x\\)', '$$10$$']);
});

it('keeps incomplete math inert and falls back to text for unsupported commands', async () => {
  const { container, rerender } = render(<TaskAnswerMarkdown text={String.raw`计算 \(x^2`} />);
  expect(container.querySelector('math')).toBeNull();
  const bad = String.raw`\(\unsupportedCommand{value}\)`;
  rerender(<TaskAnswerMarkdown text={bad + String.raw` 和 \(1+2\)`} />);
  await waitFor(() => expect(container.querySelector('math')).not.toBeNull());
  expect(container).toHaveTextContent(bad);
});
