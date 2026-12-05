import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AgentModelChoice,
  AgentModelControl,
} from '../../../../../src/features/personal-agent/composer/agent-model-control';

afterEach(() => cleanup());

const groups = [
  {
    id: 'google',
    name: 'Google',
    models: [{ id: 'gemini-4', name: 'Gemini 4 Neon' }],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    models: [
      { id: 'gpt-54', name: 'GPT-5.4' },
      { id: 'gpt-4o', name: 'GPT-4o' },
    ],
  },
];

function makeChoice(overrides: Partial<AgentModelChoice> = {}): AgentModelChoice {
  return {
    label: 'Gemini 4 Neon',
    selectedId: 'gemini-4',
    groups,
    onChoose: vi.fn().mockResolvedValue(true),
    pending: false,
    effectiveSupportedEfforts: ['low', 'medium', 'high'],
    modelDefaultEffort: 'high',
    sessionEffort: null,
    onChooseEffort: vi.fn().mockResolvedValue(true),
    effortPending: false,
    effortError: null,
    hasReasoningModels: true,
    ...overrides,
  };
}

describe('Unified AgentModelControl + ModelSelector', () => {
  it('renders trigger suffix with muted default vs amber override and exposes narrow truncation classes + full title/aria-label', () => {
    const { rerender } = render(<AgentModelControl choice={makeChoice()} disabled={false} />);

    const trigger = screen.getByRole('button', { name: /选择会话模型.*Gemini 4 Neon.*高/ });
    expect(trigger).toHaveAttribute('title', 'Gemini 4 Neon · 思考强度：高');
    const suffix = trigger.querySelector('[data-slot="model-effort-suffix"]');
    expect(suffix).toHaveTextContent('· 高');
    expect(suffix).toHaveAttribute('data-override', 'false');
    expect(suffix?.className).toContain('text-kb-ink-2');
    expect(suffix?.className).toContain('shrink-0');
    expect(suffix?.className).toContain('@max-[320px]:hidden');
    expect(trigger.querySelector('.truncate')?.className).toContain('@max-[380px]:max-w-[76px]');

    // Explicit session override deviating from model default highlights suffix in kb-amber
    rerender(<AgentModelControl choice={makeChoice({ sessionEffort: 'low' })} disabled={false} />);
    const overrideTrigger = screen.getByRole('button', { name: /选择会话模型.*Gemini 4 Neon.*低/ });
    const overrideSuffix = overrideTrigger.querySelector('[data-slot="model-effort-suffix"]');
    expect(overrideSuffix).toHaveTextContent('· 低');
    expect(overrideSuffix).toHaveAttribute('data-override', 'true');
    expect(overrideSuffix?.className).toContain('text-kb-amber');

    // Fully automatic reasoning model (no session effort, no model default) shows pure modelName
    rerender(
      <AgentModelControl choice={makeChoice({ modelDefaultEffort: null, sessionEffort: null })} disabled={false} />,
    );
    const autoTrigger = screen.getByRole('button', { name: /选择会话模型.*Gemini 4 Neon.*自动/ });
    expect(autoTrigger.querySelector('[data-slot="model-effort-suffix"]')).toBeNull();
    expect(autoTrigger).toHaveTextContent('Gemini 4 Neon');

    // Non-reasoning model (<= 1 supported efforts) shows pure modelName and classic aria-label
    rerender(
      <AgentModelControl
        choice={makeChoice({
          label: 'GPT-4o',
          selectedId: 'gpt-4o',
          effectiveSupportedEfforts: [],
          modelDefaultEffort: null,
          sessionEffort: null,
        })}
        disabled={false}
      />,
    );
    const nonReasoningTrigger = screen.getByRole('button', { name: '选择会话模型' });
    expect(nonReasoningTrigger).toHaveAttribute('title', 'GPT-4o');
    expect(nonReasoningTrigger.querySelector('[data-slot="model-effort-suffix"]')).toBeNull();
  });

  it('keeps popover open across model & effort switches, dynamically hides footer on non-reasoning models, and shows pending/error states inline', async () => {
    const onChoose = vi.fn().mockResolvedValue(true);
    const onChooseEffort = vi.fn().mockResolvedValue(true);

    const { rerender } = render(
      <AgentModelControl
        choice={makeChoice({ onChoose, onChooseEffort, modelDefaultEffort: 'high', sessionEffort: null })}
        disabled={false}
      />,
    );

    // Open unified selector
    fireEvent.click(screen.getByRole('button', { name: /选择会话模型/ }));
    expect(await screen.findByPlaceholderText('搜索模型…')).toBeVisible();
    expect(screen.getByText('思考强度')).toBeVisible();
    expect(screen.getByText('跟随默认 (高)')).toBeVisible();

    // Click effort segment -> triggers onChooseEffort and keeps popover open!
    const lowBtn = screen.getByRole('radio', { name: '低' });
    fireEvent.click(lowBtn);
    expect(onChooseEffort).toHaveBeenCalledWith('low');
    expect(screen.getByPlaceholderText('搜索模型…')).toBeVisible();

    // Clicking "自动" passes null
    rerender(
      <AgentModelControl
        choice={makeChoice({ onChoose, onChooseEffort, modelDefaultEffort: 'high', sessionEffort: 'low' })}
        disabled={false}
      />,
    );
    expect(screen.getByText('轻量思考，响应更快')).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '自动' }));
    expect(onChooseEffort).toHaveBeenCalledWith(null);

    // Inline pending spinner & inline kb-danger error stay inside open popover
    rerender(
      <AgentModelControl
        choice={makeChoice({
          onChoose,
          onChooseEffort,
          effortPending: true,
          effortError: '当前模型不支持所选思考强度',
        })}
        disabled={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('当前模型不支持所选思考强度');
    expect(screen.getByRole('radio', { name: '高' })).toBeDisabled();

    // Selecting another reasoning model keeps popover open and refreshes footer options
    rerender(<AgentModelControl choice={makeChoice({ onChoose, onChooseEffort })} disabled={false} />);
    fireEvent.click(screen.getByRole('option', { name: 'GPT-5.4' }));
    expect(onChoose).toHaveBeenCalledWith('gpt-54');
    expect(screen.getByPlaceholderText('搜索模型…')).toBeVisible();

    rerender(
      <AgentModelControl
        choice={makeChoice({
          label: 'GPT-5.4',
          selectedId: 'gpt-54',
          effectiveSupportedEfforts: ['low', 'medium', 'high', 'xhigh'],
          modelDefaultEffort: 'medium',
          sessionEffort: null,
          onChoose,
          onChooseEffort,
        })}
        disabled={false}
      />,
    );
    expect(screen.getByRole('radio', { name: '极高' })).toBeVisible();
    expect(screen.getByText('跟随默认 (中)')).toBeVisible();

    // Selecting non-reasoning model keeps popover open and hides footer cleanly
    fireEvent.click(screen.getByRole('option', { name: 'GPT-4o' }));
    expect(onChoose).toHaveBeenCalledWith('gpt-4o');
    rerender(
      <AgentModelControl
        choice={makeChoice({
          label: 'GPT-4o',
          selectedId: 'gpt-4o',
          effectiveSupportedEfforts: [],
          modelDefaultEffort: null,
          sessionEffort: null,
          onChoose,
          onChooseEffort,
        })}
        disabled={false}
      />,
    );
    expect(screen.getByPlaceholderText('搜索模型…')).toBeVisible();
    expect(screen.queryByText('思考强度')).not.toBeInTheDocument();

    // Escape closes popover
    fireEvent.keyDown(screen.getByPlaceholderText('搜索模型…'), { key: 'Escape' });
    expect(screen.queryByPlaceholderText('搜索模型…')).not.toBeInTheDocument();
  });
});
