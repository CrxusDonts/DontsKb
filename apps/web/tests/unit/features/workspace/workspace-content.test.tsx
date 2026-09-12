import { createEmptyDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { DocumentWorkspaceHost, WorkspaceContent } from '../../../../src/features/workspace/workspace-content';
import { useWorkspaceLiveContent } from '../../../../src/features/workspace/workspace-live-content';
import type { WorkspaceShellProps } from '../../../../src/features/workspace/workspace-shell';
const renders = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/features/workspace/workspace-shell', () => ({
  WorkspaceShell: (props: WorkspaceShellProps) => {
    renders(props.documentTitle);
    return (
      <>
        <h1>{props.documentTitle}</h1>
        <button onClick={() => props.onDocumentTitleChange?.('renamed')}>rename</button>
        <Region id={props.currentDocumentId} />
        {props.editor}
      </>
    );
  },
}));
function Region({ id }: { id?: string | undefined }) {
  const live = useWorkspaceLiveContent(id);
  return (
    <output data-testid="live">
      {live?.documentContent?.content?.[0]?.attrs?.blockId as string}
      {live?.history}
    </output>
  );
}
it('updates live content without republishing shell props and invokes the latest callback', () => {
  const rename = vi.fn();
  function Page() {
    const [version, setVersion] = useState(0);
    const [title, setTitle] = useState('Title');
    return (
      <WorkspaceContent
        currentDocumentId="doc"
        documentTitle={title}
        documentContent={createEmptyDocument(`block-${version}`)}
        history={<span>history-{version}</span>}
        onDocumentTitleChange={() => rename(version)}
        editor={
          <>
            <button onClick={() => setVersion(v => v + 1)}>edit</button>
            <button onClick={() => setTitle('Next title')}>title</button>
          </>
        }
      />
    );
  }
  render(
    <DocumentWorkspaceHost>
      <Page />
    </DocumentWorkspaceHost>,
  );
  renders.mockClear();
  fireEvent.click(screen.getByText('edit'));
  expect(screen.getByTestId('live')).toHaveTextContent('block-1history-1');
  expect(renders).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('rename'));
  expect(rename).toHaveBeenCalledWith(1);
  fireEvent.click(screen.getByText('title'));
  expect(screen.getByRole('heading')).toHaveTextContent('Next title');
});
it('clears live regions on loading and publishes the next document without retaining old content', () => {
  const view = (id: string, loaded: boolean) => (
    <DocumentWorkspaceHost>
      <WorkspaceContent
        currentDocumentId={id}
        documentTitle={id}
        documentContent={loaded ? createEmptyDocument(`block-${id}`) : undefined}
        history={loaded ? <span>history-{id}</span> : undefined}
        editor={null}
      />
    </DocumentWorkspaceHost>
  );
  const rendered = render(view('first', true));
  expect(screen.getByTestId('live')).toHaveTextContent('block-first');
  rendered.rerender(view('second', false));
  expect(screen.getByTestId('live')).toBeEmptyDOMElement();
  rendered.rerender(view('second', true));
  expect(screen.getByTestId('live')).toHaveTextContent('block-secondhistory-second');
  expect(screen.getByTestId('live')).not.toHaveTextContent('first');
});
