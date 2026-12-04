import { getRouteApi } from '@tanstack/react-router';
import { BlogPage } from '../../features/blog/blog-page';

const publishingRoute = getRouteApi('/_workspace/publishing');

export function PublishingRoute() {
  return <BlogPage initialTab={publishingRoute.useSearch().tab} />;
}
