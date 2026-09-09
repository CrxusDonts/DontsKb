import { useId, useState, type ReactNode } from 'react';
export function SettingsField({ label, error, children }: { label: string; error?: string | undefined; children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string | undefined }) => ReactNode }) {
  const id = useId();
  return <div className="settings-field"><label htmlFor={id}>{label}</label>{children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined })}{error && <p className="settings-field-error" id={`${id}-error`}>{error}</p>}</div>;
}
export function SecretField({ label, value, configured, error, onChange }: { label: string; value: string | null | undefined; configured: boolean; error?: string | undefined; onChange: (value: string | null) => void }) {
  const state = value === null ? '待清除' : value ? '待替换' : configured ? '已配置' : '未配置';
  return <div className="settings-secret"><SettingsField label={`${label} · ${state}`} error={error}>{props => <input {...props} type="password" autoComplete="new-password" value={value ?? ''} placeholder={configured ? '留空保留现有密钥' : '输入服务密钥'} onChange={e => onChange(e.target.value)} />}</SettingsField><button type="button" disabled={value === null || (!configured && !value)} onClick={() => onChange(null)}>清除{label}</button>{value === null && <button type="button" onClick={() => onChange('')}>撤销清除</button>}</div>;
}
export function DomainField({ label, value, error, onChange }: { label: string; value: string[]; error?: string | undefined; onChange: (value: string[]) => void }) {
  const [text, setText] = useState(value.join('\n'));
  return <SettingsField label={label} error={error}>{props => <textarea {...props} rows={3} value={text} placeholder="每行一个域名，例如 example.com" onChange={event => { setText(event.target.value); onChange(event.target.value.split(/[\n,，]/).map(v => v.trim()).filter(Boolean)); }} />}</SettingsField>;
}
