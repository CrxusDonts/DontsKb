import { ToastStack } from '@dontskb/ui/kit/toast-stack';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Combobox } from '@dontskb/ui/kit/combobox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@dontskb/ui/kit/dialog';
import { Field } from '../../../src/ui/field';
import { Input } from '@dontskb/ui/kit/input';
import { PagePicker } from '../../../src/ui/page-picker';
import { ChoiceSelect as Select } from '../../support/choice-select';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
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
        <Checkbox
          checked={checked}
          mixed={!checked}
          onCheckedChange={next => setChecked(next === true)}
          className="pointer-coarse:size-11"
        />
        选择本页
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <Switch
          checked={enabled}
          onCheckedChange={setEnabled}
          className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        />
        即时开关
      </label>
      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogTrigger asChild>
          <Button>打开整理弹窗</Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>整理弹窗</DialogTitle>
          <Select aria-label="弹窗类型" value={kind} onValueChange={setKind}>
            <option value="">全部</option>
            <option value="note">想法</option>
            <option value="quote">摘录</option>
          </Select>
          <Button onClick={() => setDialog(false)}>完成整理</Button>
        </DialogContent>
      </Dialog>
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger asChild>
          <Button ref={menuTrigger}>整理菜单</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label="整理菜单">
          <MenuItem>关联</MenuItem>
          <MenuItem disabled>不可用</MenuItem>
          <MenuItem onSelect={() => setMenu(false)}>归档</MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip content="完整操作说明" delay={120}>
        <Button>操作说明</Button>
      </Tooltip>
      <ToastStack items={[{ id: 'persistent', tone: 'error', content: '持久错误，不自动消失' }]} onDismiss={() => {}} />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <TooltipProvider>
    <Fixture />
  </TooltipProvider>,
);
