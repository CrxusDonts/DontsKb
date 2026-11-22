import { parseBlogSearchEnvelope } from './search-response';

export function initializeStaticSearch() {
  const root = document.querySelector<HTMLElement>('[data-static-search]');
  if (!root) return;
  const query = new URLSearchParams(location.search);
  const text = (query.get('q') ?? '').trim().slice(0, 100);
  const rawPage = Number(query.get('page') ?? 1);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 10000) : 1;
  const input = root.querySelector<HTMLInputElement>('input')!;
  const status = root.querySelector<HTMLElement>('[data-search-status]')!;
  const results = root.querySelector<HTMLElement>('[data-search-results]')!;
  const pagination = root.querySelector<HTMLElement>('[data-search-pagination]')!;
  input.value = text;
  if (!text) return;
  const key = root.dataset.staticSearch!;
  status.textContent = '正在搜索…';
  const params = new URLSearchParams({ q: text, page: String(page) });
  void fetch(`/api/v1/public/blog/${encodeURIComponent(key)}/search?${params}`, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
    .then(async response => {
      if (!response.ok) throw new Error();
      return parseBlogSearchEnvelope(await response.json(), page);
    })
    .then(data => {
      status.textContent = `找到 ${data.total} 篇文章`;
      for (const post of data.items) {
        const link = document.createElement('a');
        link.className = 'post-row';
        link.href = `/blog/${encodeURIComponent(key)}/${encodeURIComponent(post.slug)}`;
        const time = document.createElement('time');
        time.dateTime = post.publishedAt;
        time.textContent = new Date(post.publishedAt).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: '2-digit',
          timeZone: 'UTC',
        });
        const title = document.createElement('span');
        title.className = 'post-title';
        if (post.pinned) {
          const pin = document.createElement('small');
          pin.className = 'pin';
          pin.textContent = '置顶';
          title.append(pin);
        }
        title.append(document.createTextNode(post.title));
        const ns = 'http://www.w3.org/2000/svg';
        const arrow = document.createElementNS(ns, 'svg');
        for (const [name, value] of Object.entries({
          class: 'motion-arrow',
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'aria-hidden': 'true',
          focusable: 'false',
        }))
          arrow.setAttribute(name, value);
        for (const [className, d] of [
          ['arrow-stem', 'M5 12h14'],
          ['arrow-head', 'm12 5 7 7-7 7'],
        ]) {
          const path = document.createElementNS(ns, 'path');
          path.setAttribute('class', className!);
          path.setAttribute('d', d!);
          arrow.append(path);
        }
        link.append(time, title, arrow);
        results.append(link);
      }
      if (!data.items.length) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = '还没有发布文章。新的文字，会在这里慢慢积累。';
        results.append(empty);
      }
      const add = (number: number, label: string) => {
        const link = document.createElement('a');
        link.href = `?${new URLSearchParams({ q: text, page: String(number) })}`;
        link.textContent = label;
        pagination.append(link);
      };
      if (page > 1) add(page - 1, '← 上一页');
      if (page * data.pageSize < data.total) add(page + 1, '下一页 →');
    })
    .catch(() => {
      status.textContent = '暂时无法搜索，请稍后重试。';
    });
}
