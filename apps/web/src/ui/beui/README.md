# Web UI adapters

Shared controls and BeUI source records now live in [`packages/ui`](../../../../../packages/ui/src/beui/README.md). Web `ui/` modules re-export the public workspace package to keep existing feature imports stable.

`segmented-control.tsx` retains the BeUI tabs indicator adapted to an accessible choice group, distinct from content Tabs. Its upstream MIT copyright remains in `LICENSE`. Web-specific editor Select colors stay in `brand-select.css`; notification/undo lifecycles stay in the Web UI.
