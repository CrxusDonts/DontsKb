# beUI adaptations

Source: <https://beui.dev/> / <https://github.com/starc007/ui-components>, retrieved 2026-10-05.

- `press-feedback.ts` adapts `button-base` press feedback and spring constants. Native DOM buttons preserve React pointer handlers, refs, form semantics and editor focus prevention. Hover scaling, ripple, magnetic and metallic variants are omitted.
- `../segmented-control.tsx` adapts `tabs` shared-layout selection. It uses an accessible button group for application choices, skips disabled choices during keyboard navigation and keeps each control's dimensions stable.

The public registry source is MIT licensed; its copyright and license are preserved in `LICENSE`. Application colors come only from `styles/tokens.css`; Tailwind maps them to the shadcn semantic names. Phosphor is the application's icon family. Motion respects reduced-motion. Business state, search, drafts and confirmations remain owned by each feature.
