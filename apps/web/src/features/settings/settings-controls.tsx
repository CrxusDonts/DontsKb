import { useId, useState, type ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';
import { Button } from '../../ui/button';
import { inputClassName } from '../../ui/input';

type SettingsControlProps = {
  id: string;
  className: string;
  'aria-invalid': boolean;
  'aria-describedby'?: string | undefined;
};

export function SettingsField({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | undefined;
  children: (props: SettingsControlProps) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="my-5 min-w-0">
      <label className="mb-2 block text-sm font-medium text-foreground" htmlFor={id}>
        {label}
      </label>
      {children({
        id,
        className: inputClassName,
        'aria-invalid': Boolean(error),
        'aria-describedby': error ? `${id}-error` : undefined,
      })}
      {error && (
        <p className="mt-2 mb-0 text-xs leading-5 text-danger" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function SecretField({
  label,
  value,
  configured,
  error,
  onChange,
}: {
  label: string;
  value: string | null | undefined;
  configured: boolean;
  error?: string | undefined;
  onChange: (value: string | null) => void;
}) {
  const state = value === null ? '待清除' : value ? '待替换' : configured ? '已配置' : '未配置';
  return (
    <div className="min-w-0">
      <SettingsField label={`${label} · ${state}`} error={error}>
        {props => (
          <input
            {...props}
            type="password"
            autoComplete="new-password"
            value={value ?? ''}
            placeholder={configured ? '留空保留现有密钥' : '输入服务密钥'}
            onChange={e => onChange(e.target.value)}
          />
        )}
      </SettingsField>
      <Button
        variant="ghost"
        size="sm"
        className="mr-2 mb-2 min-h-11"
        type="button"
        disabled={value === null || (!configured && !value)}
        onClick={() => onChange(null)}
      >
        清除{label}
      </Button>
      {value === null && (
        <Button variant="ghost" size="sm" className="mr-2 mb-2 min-h-11" type="button" onClick={() => onChange('')}>
          撤销清除
        </Button>
      )}
    </div>
  );
}

export function DomainField({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: string[];
  error?: string | undefined;
  onChange: (value: string[]) => void;
}) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <SettingsField label={label} error={error}>
      {props => (
        <textarea
          {...props}
          className={twMerge(props.className, 'min-h-24 resize-y leading-6')}
          rows={3}
          value={text}
          placeholder="每行一个域名，例如 example.com"
          onChange={event => {
            setText(event.target.value);
            onChange(
              event.target.value
                .split(/[\n,，]/)
                .map(v => v.trim())
                .filter(Boolean),
            );
          }}
        />
      )}
    </SettingsField>
  );
}
