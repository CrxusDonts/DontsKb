import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useThemePreference } from '../../../src/app/theme';
import { AppProviders } from '../../../src/app/providers';
import { HtmlPreview } from '../../../src/features/html/html-preview';
import '../../../src/styles/tailwind.css';

function RuntimeFixture() {
  const [, setTheme] = useThemePreference();
  const [source, setSource] = useState('');
  const [title, setTitle] = useState('运行夹具');
  const [runtime, setRuntime] = useState<{ source: string; title: string; instance: string } | null>(null);
  return (
    <section aria-label="HTML 运行夹具" style={{ maxWidth: 960, margin: 'auto', padding: 16 }}>
      <fieldset>
        <legend>页面主题</legend>
        <button onClick={() => setTheme('light')}>浅色</button>
        <button onClick={() => setTheme('dark')}>深色</button>
        <button onClick={() => setTheme('system')}>跟随系统</button>
      </fieldset>
      <label>
        标题
        <input aria-label="标题" value={title} onChange={event => setTitle(event.currentTarget.value)} />
      </label>
      <label>
        HTML 代码
        <textarea
          aria-label="HTML 代码"
          value={source}
          onChange={event => setSource(event.currentTarget.value)}
          style={{ width: '100%', height: 160 }}
        />
      </label>
      <button onClick={() => setRuntime({ source, title, instance: crypto.randomUUID() })}>刷新预览</button>
      {runtime && (
        <HtmlPreview
          key={runtime.instance}
          source={runtime.source}
          title={runtime.title}
          externalResources={true}
          height={420}
        />
      )}
    </section>
  );
}
createRoot(document.getElementById('root')!).render(
  <AppProviders>
    <RuntimeFixture />
  </AppProviders>,
);
