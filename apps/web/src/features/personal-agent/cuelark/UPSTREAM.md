# Cuelark UI in the Agent workspace

The source is the public [cuelark/ui repository at bfd8c632](https://github.com/cuelark/ui/tree/bfd8c632cd9f7266c62a57101eb02094c7104552). The [Agents showcase](https://ui.cuelark.com/agents) demonstrates the interaction of the registry components. The following paths refer to that revision. The Web workspace owns this copy so its protocol-specific changes can be reviewed alongside the callers.

| Upstream path | Files adopted |
| --- | --- |
| `src/registry/cuelark/ui/` | `artifact`, `badge`, `button`, `card`, `chain-of-thought`, `checkpoint`, `code-block`, `collapsible`, `command`, `confirmation`, `context-meter`, `conversation`, `dialog`, `dropdown-menu`, `file-diff`, `file-tree`, `hover-card`, `inline-citation`, `input`, `message`, `model-selector`, `plan`, `popover`, `prompt-input`, `queue`, `reasoning`, `select`, `sheet`, `sources`, `subagent`, `suggestions`, `switch`, `tabs`, `terminal`, `text-shimmer`, `textarea`, `toggle-group`, `tool`, `tooltip`, `trace-waterfall` (all `.tsx`; overlapping base primitives delegate to `@dontskb/ui/kit/*`) |
| `src/lib/` | `utils.ts`, ref composition from `motion.ts` in `command.tsx` |
| `src/styles/cuelark.css` | Agent-specific color, type, control size, focus, motion and surface tokens in `theme.css` |

Agent loading indicators use the shared DontsApp Spinner and Skeleton. The other registry components resolve inside this directory. Cuelark surface, text, border, selection and status roles inherit the workspace palette inside `.cuelark-agent`, including portal roots. Cuelark retains its component shapes, elevation and typography. Search and model selection follow catalog groups and configuration IDs. PromptInput takes the product composer and its existing request lifecycle. Sources supports the stored reference identity and its real open action. The conversation scroll control has its own row so it keeps clear of approval actions. On narrow screens the artifact header keeps the return control and filename visible and puts secondary actions in a menu. Article sources use a document icon and the recorded revision. The conversation renders a compact Tool row for each recorded call. Its detail reads the scoped execution-item endpoint. Chain of Thought displays observable steps, and Reasoning displays the public summary provided by the model. Confirmation reads the persisted approval state. Markdown, the document reader, artifact sandbox, and attachment access use the existing DontsApp contracts. The demo's sample messages and simulated states are excluded.

Sheets, dialogs and popovers use the [shared kit transitions](../../../../../../packages/ui/src/kit/transitions.css). The artifact preview moves with its panel. Loading a conversation shows history, approval cards and file diffs immediately. A locally staged message gets a short opacity transition while sending. Restored messages skip this transition. System reduced motion stops live indicators and makes task and proposal jumps instant. See the [motion regression tests](../../../../tests/unit/features/personal-agent/agent-motion.test.tsx).

The File Tree resets list markers and spacing inside its own lists because the host omits Tailwind Preflight. Its file rows use the workspace path for selection and preview.

`SubagentGroup` and `SubagentRow` adapt `subagent` to the DontsApp Native grouped list surface (a collapsible borderless timeline trigger or static details eyebrow over one unified `kb-glass-panel rounded-kb-tile py-1` panel with `0.5px` `ms-10` inset hairlines), 4 statuses (`running`, `done`, `error` with timeout clock distinction, `cancelled`) using bare `15px` status glyphs, single-line completed rows and two-line running (`TextShimmer` live activity) or diagnostic rows, a short color transition on the status icon, single `ChevronRight` drill-in via `onOpen` with stretched overlay and `relative z-10` isolated action pills (zero nested `<button>`), and `#87` `grid-cols-1` overflow containment. `TraceWaterfall` is adapted to the Native reading sheet (`kb-reading-sheet rounded-kb-panel`) without fabricated `$cost`, fixes grid-aligned tick lines via `col-start-2`, uses default-open `collapsedIds` for streaming trees, guards empty spans, throttles live ticking (`150ms` / `1000ms` under reduced motion), extends ruler steps up to `600s`, and adds `onSelectSpan` / `onExpandSpan` callbacks.

### Distribution notices

| Package | Version | License |
| --- | --- | --- |
| Geist Mono Latin variable | Fontsource 5.3.0 | [SIL Open Font License 1.1](../../../../public/licenses/Geist-Mono-OFL.txt) |
| Cuelark UI | bfd8c632 | MIT, copyright 2026 Cuelark |
| class-variance-authority | 0.7.1 | Apache-2.0 |
| clsx, cmdk, radix-ui, tw-animate-css | 2.1.1, 1.1.1, 1.8.1, 1.4.0 | MIT |
| React, React DOM | 19.2.8 | MIT |
| lucide-react | 1.70.0 | ISC, with the bundled icon notices |
| tailwind-merge, Tailwind CSS | 3.6.0, 4.3.3 | MIT |

The tool card uses the Latin, upright weight axis from the same `@fontsource-variable/geist-mono` package as the upstream site. Web serves the WOFF2 locally. Flutter bundles its decompressed TrueType face and registers the OFL notice.

The [original MIT notice](../../../../public/licenses/Cuelark-MIT.txt) ships at `/licenses/Cuelark-MIT.txt`. Vite writes notices for the bundled packages to `/licenses/dependencies.md` in the build. Flutter carries the Cuelark notice in its native license registry. Check the lockfile and distributed notices when updating any dependency.
