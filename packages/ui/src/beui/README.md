# BeUI adapters

Public primitives live in `@dontskb/ui`. Upstream MIT copyright is in `LICENSE`; reviewed source URLs, dates and SHA-256 are in `provenance.json`.

- Button: `button-base` press feedback, native button/ref/events; no ripple or magnetic hover.
- Input/Field/Textarea: BeUI input field pattern with native DOM events, name/value and autocomplete. Labels/descriptions/errors live in Field; no error shake. Plain Textarea is reserved for autosized page headings; the assistant uses PromptInput.
- Select: ordinary BeUI select trigger/chevron, option/check and panel. Application adapter adds Floating UI collision/scroll positioning, dialog portals, native form value, disabled skipping, typeahead, keyboard and IME handling. No Radix Select dependency, blur/stagger or shape unfolding.
- Combobox/PagePicker: the BeUI input-based combobox, option registry and active-option engine; Floating UI/dialog portal and native hidden form field keep project contracts. Page IDs remain authoritative; full paths distinguish titles.
- Checkbox/Switch: BeUI mark/thumb transitions on native inputs, preserving form submission, label clicks, mixed state and disabled. Switch is for immediate preferences; draft settings remain Checkbox.
- Dialog: BeUI centered surface and quiet entrance on a native dialog. Feature-owned media/draft lifecycles use DialogFrame; existing in-place modal controllers use DialogSurface. Public Dialog owns controlled show/close and post-commit focus return.
- Menu/Popover/Tooltip: upstream surface/navigation patterns, Phosphor and semantic tokens. Feature controllers keep editor bookmarks, hover truncation and close protection. Controlled ContextMenu owns point clamping/outside dismissal/keyboard/typeahead and focus return; page-tree retains commands. Menu navigation skips disabled commands and composition keys.

Colors/dimensions are owned by `tokens.css` and the Tailwind semantic mapping. No Preflight is installed. Platform/engine exceptions are native file/hidden inputs, contenteditable, media canvas, Headless Tree/dnd-kit. Notifications and undo receipts remain separate business-owned lifecycles.

- Tooltip: upstream delayed show/hide and hover gap, actual anchor ref/description, native focus and composition-safe Escape; tree truncation predicate stays in the feature.
- ToastStack: upstream controlled stack/layout; ordinary notification topic/timers/retry remain in the feature, all persistent errors retained. Undo ToastNotice stays tied to its original receipt.
- Agent: Message/Bubble, Scroller, PromptInput, StreamingResponse, Citations, AgentActivity, ThinkingShimmer, TodoList, ToolResult, ApprovalCard and CodeBlock adapters are under `agents/` and exported through `agent-*` entry points. Scroller/Prompt are the sole transcript/composer interaction owners. Runtime, draft/session, task acceptance and approval/preview remain in Web. ThinkingShimmer is an honest static stage label; hidden model reasoning is never rendered.
- AgentDisclosure keeps collapsed content inert. Remote favicon, demo navigation/model/action state, question workflows and Shiki are omitted. Code defaults to safe text; Web supplies lazy lowlight only for fenced code. No Voice Orb, Image Generation or Tool Approval is claimed as integrated.

Registry entries often include transitive demo components. Provenance lists reviewed source for each actual adapter, not a count of everything downloaded. Some adapters extract only the useful controlled surface; adaptations are explicit. Source MIT copyright remains in `LICENSE`.
