import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DomainField, SecretField } from '../../../../src/features/settings/settings-controls';

it('labels existing secrets without displaying them and makes clearing explicit', () => {
  const onChange = vi.fn();
  const { rerender } = render(<SecretField label="API Key" configured value={undefined} onChange={onChange} />);
  expect(screen.getByLabelText('API Key · 已配置')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: '清除API Key' }));
  expect(onChange).toHaveBeenLastCalledWith(null);
  rerender(<SecretField label="API Key" configured value={null} onChange={onChange} />);
  expect(screen.getByLabelText('API Key · 待清除')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: '撤销清除' }));
  expect(onChange).toHaveBeenLastCalledWith('');
});
it('preserves domain typing separators while publishing trimmed domain values and field feedback', () => {
  const onChange = vi.fn();
  render(<DomainField label="域名" value={[]} error="域名格式错误" onChange={onChange} />);
  const input = screen.getByLabelText('域名');
  fireEvent.change(input, { target: { value: 'example.com\n' } });
  expect(input).toHaveValue('example.com\n');
  expect(onChange).toHaveBeenLastCalledWith(['example.com']);
  expect(input).toHaveAccessibleDescription('域名格式错误');
});
it('restores saved domains after discarding a draft without removing matching typing separators', () => {
  const onChange = vi.fn();
  const { rerender } = render(<DomainField label="域名" value={[]} onChange={onChange} />);
  fireEvent.change(screen.getByLabelText('域名'), { target: { value: 'example.com\n' } });
  rerender(<DomainField label="域名" value={['example.com']} onChange={onChange} />);
  expect(screen.getByLabelText('域名')).toHaveValue('example.com\n');
  rerender(<DomainField label="域名" value={[]} onChange={onChange} />);
  expect(screen.getByLabelText('域名')).toHaveValue('');
});
