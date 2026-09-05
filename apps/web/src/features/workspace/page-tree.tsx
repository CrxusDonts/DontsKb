import {
  CaretDown,
  CaretLeft,
  DotsThree,
  FileText,
  MagnifyingGlass,
  Plus,
} from '@phosphor-icons/react';

interface PageTreeProps {
  onCollapse: () => void;
  onCreatePage?: (() => void) | undefined;
  createPageBusy?: boolean | undefined;
}

const pages = [
  { label: 'Today', current: true },
  { label: 'Inbox' },
  { label: 'Projects' },
  { label: 'Research' },
];

export function PageTree({ onCollapse, onCreatePage, createPageBusy = false }: PageTreeProps) {
  return (
    <nav aria-label="Pages" className="page-tree workspace-panel">
      <div className="panel-heading">
        <span className="workspace-name">DontsKb</span>
        <button className="icon-button" type="button" aria-label="Collapse pages" onClick={onCollapse}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="panel-actions">
        <button className="utility-button" type="button" aria-label="Search pages">
          <MagnifyingGlass aria-hidden="true" size={16} />
          <span>Search</span>
        </button>
        <button
          className="icon-button"
          type="button"
          aria-label="Create new page"
          disabled={createPageBusy || onCreatePage === undefined}
          onClick={onCreatePage}
        >
          <Plus aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="tree-section">
        <button className="tree-section-label" type="button" aria-label="Toggle workspace pages" aria-expanded="true">
          <CaretDown aria-hidden="true" size={14} weight="bold" />
          <span>Workspace</span>
          <DotsThree aria-hidden="true" size={18} />
        </button>
        <ul className="page-list">
          {pages.map((page) => (
            <li key={page.label}>
              <button
                className="page-link"
                type="button"
                aria-current={page.current ? 'page' : undefined}
              >
                <FileText aria-hidden="true" size={16} />
                <span>{page.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
