# BeUI adapters

Public primitives live in `@dontskb/ui`. Upstream MIT copyright is in `LICENSE`; reviewed source URLs, dates and SHA-256 are in `provenance.json`.

- Button: `button-base` press feedback, native button/ref/events; no ripple or magnetic hover.
- Input/Field/Textarea: BeUI input field pattern with native DOM events, name/value and autocomplete. Labels/descriptions/errors live in Field; no error shake. Plain Textarea is reserved for autosized page headings and the assistant composer.
- Select: ordinary BeUI select trigger/chevron, option/check and panel. Application adapter adds Floating UI collision/scroll positioning, dialog portals, native form value, disabled skipping, typeahead, keyboard and IME handling. No Radix Select dependency, blur/stagger or shape unfolding.
- Combobox/PagePicker: search over the same selection contract. Page IDs remain authoritative; full paths distinguish titles.
- Checkbox/Switch: BeUI mark/thumb transitions on native inputs, preserving form submission, label clicks, mixed state and disabled. Switch is for immediate preferences; draft settings remain Checkbox.
- Dialog: BeUI centered surface and quiet entrance on a native dialog. Feature-owned media/draft lifecycles use DialogFrame; existing in-place modal controllers use DialogSurface. Public Dialog owns controlled show/close and post-commit focus return.
- Menu/Popover/Tooltip: upstream surface/navigation patterns, Phosphor and semantic tokens. Feature controllers keep editor bookmarks, tree coordinates, hover truncation and close protection. Menu navigation skips disabled commands and composition keys.

Colors/dimensions are owned by `tokens.css` and the Tailwind semantic mapping. No Preflight is installed. Platform/engine exceptions are native file/hidden inputs, contenteditable, media canvas, Headless Tree/dnd-kit and assistant-ui. Notifications and undo receipts remain separate business-owned lifecycles.
