import { ToastStack } from '@dontskb/ui/toast-stack';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '../../../src/ui/button';
import { Checkbox } from '../../../src/ui/checkbox';
import { Combobox } from '../../../src/ui/combobox';
import { ContextMenu, ContextMenuItem as MenuItem } from '../../../src/ui/context-menu';
import { Dialog } from '../../../src/ui/dialog';
import { Field } from '../../../src/ui/field';
import { Input } from '../../../src/ui/input';
import { PagePicker } from '../../../src/ui/page-picker';
import { Select } from '../../../src/ui/select';
import { Switch } from '../../../src/ui/switch';
import { Textarea } from '../../../src/ui/textarea';
import { Tooltip } from '../../../src/ui/tooltip';
import '../../../src/styles/tokens.css';
import '../../../src/styles/tailwind.css';

function Fixture() {
  const [kind, setKind] = useState('');
  const [model, setModel] = useState('legacy');
  const [page, setPage] = useState('');
  const [checked, setChecked] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [dialog, setDialog] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  return (
    <main className="mx-auto grid max-w-2xl min-w-0 grid-cols-1 gap-5 p-4 font-ui text-foreground">
      <h1 className="m-0 text-xl">组件契约</h1>
      <Field label="标题" description="保存后可以修改" error="请填写标题">
        {props => <Input {...props} name="title" />}
      </Field>
      <label className="grid gap-2 text-sm">
        备注
        <Textarea aria-label="备注" rows={3} />
      </label>
      <Select aria-label="类型" name="kind" value={kind} onValueChange={setKind}>
        <option value="">全部</option>
        <option value="note">想法</option>
        <option value="disabled" disabled>
          不可用
        </option>
        <option value="quote">摘录</option>
      </Select>
      <Combobox aria-label="模型" value={model} onValueChange={setModel}>
        <option value="legacy">当前模型（目录外）</option>
        {Array.from({ length: 50 }, (_, i) => (
          <option key={i} value={`model-${i}`}>
            模型 {i}
          </option>
        ))}
      </Combobox>
      <PagePicker aria-label="目标页面" value={page} onValueChange={setPage}>
        <option value="">工作区根目录</option>
        <option value="a">研究 / 资料</option>
        <option value="b">工作 / 资料</option>
      </PagePicker>
      <label className="flex min-h-11 items-center gap-3">
        <Checkbox checked={checked} mixed={!checked} onChange={event => setChecked(event.target.checked)} />
        选择本页
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <Switch checked={enabled} onChange={event => setEnabled(event.target.checked)} />
        即时开关
      </label>
      <Button onClick={() => setDialog(true)}>打开整理弹窗</Button>
      <Button ref={menuTrigger} onClick={() => setMenu(value => !value)}>
        整理菜单
      </Button>
      <Tooltip content="完整操作说明" delay={120}>
        <Button>操作说明</Button>
      </Tooltip>
      <ToastStack items={[{ id: 'persistent', tone: 'error', content: '持久错误，不自动消失' }]} onDismiss={() => {}} />
      {menu && (
        <ContextMenu
          open
          point={{
            x: menuTrigger.current?.getBoundingClientRect().left ?? 8,
            y: menuTrigger.current?.getBoundingClientRect().bottom ?? 8,
          }}
          returnFocusRef={menuTrigger}
          onOpenChange={setMenu}
          aria-label="整理菜单"
        >
          <MenuItem>关联</MenuItem>
          <MenuItem disabled>不可用</MenuItem>
          <MenuItem onClick={() => setMenu(false)}>归档</MenuItem>
        </ContextMenu>
      )}
      <Dialog open={dialog} onOpenChange={setDialog} aria-label="整理弹窗">
        <h2 className="mt-0 text-lg">整理弹窗</h2>
        <Select aria-label="弹窗类型" value={kind} onValueChange={setKind}>
          <option value="">全部</option>
          <option value="note">想法</option>
          <option value="quote">摘录</option>
        </Select>
        <Button className="mt-4" onClick={() => setDialog(false)}>
          完成整理
        </Button>
      </Dialog>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
