import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { ToolPage } from '../../features/tool-plugin/tool-page';

const toolRoute = getRouteApi('/tool');

export function ToolRoute() {
  const { sessionAuth, documentApi, captureApi, assetApi, versionApi } = toolRoute.useRouteContext();
  const search = toolRoute.useSearch();
  const navigate = useNavigate();
  return (
    <ToolPage
      search={search}
      session={sessionAuth}
      documentApi={documentApi}
      captureApi={captureApi}
      assetApi={assetApi}
      versionApi={versionApi}
      onNavigate={nextSearch => navigate({ to: '/tool', search: nextSearch, replace: true })}
    />
  );
}
