import { expect } from '@playwright/test';

export async function assertDiagramRendered(editor, timeout = 30000) {
  const diagram = editor.getByRole('img', { name: 'Mermaid 图表', exact: true }).first();
  await expect(diagram).toBeVisible({ timeout });
  await expect.poll(() => diagram.evaluate(image => image.complete && image.naturalWidth > 0), { timeout }).toBe(true);
}
