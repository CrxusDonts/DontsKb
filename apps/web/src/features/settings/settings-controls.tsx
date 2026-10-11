import { type ReactNode, useEffect, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import { Button } from '../../ui/button';
import { Field } from '../../ui/field';
import { Input, inputClassName } from '../../ui/input';
import { Textarea } from '../../ui/textarea';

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
  return (
    <Field label={label} error={error} layout="row" className="settings-field">
      {props => children({ ...props, className: inputClassName })}
    </Field>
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
    <div className="min-w-0 [&>div]:border-b-0">
      <SettingsField label={`${label} · ${state}`} error={error}>
        {props => (
          <Input
            {...props}
            type="password"
            autoComplete="new-password"
            value={value ?? ''}
            placeholder={configured ? '留空保留现有密钥' : '输入服务密钥'}
            onChange={e => onChange(e.target.value)}
          />
        )}
      </SettingsField>
      <div className="settings-secret-actions">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={value === null || (!configured && !value)}
          onClick={() => onChange(null)}
        >
          清除{label}
        </Button>
        {value === null && (
          <Button variant="ghost" size="sm" type="button" onClick={() => onChange('')}>
            撤销清除
          </Button>
        )}
      </div>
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
  useEffect(() => {
    setText(current =>
      current
        .split(/[\n,，]/)
        .map(item => item.trim())
        .filter(Boolean)
        .join('\n') === value.join('\n')
        ? current
        : value.join('\n'),
    );
  }, [value]);
  return (
    <SettingsField label={label} error={error}>
      {props => (
        <Textarea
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
