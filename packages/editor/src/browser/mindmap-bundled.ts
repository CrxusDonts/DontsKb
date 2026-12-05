/// <reference path="./css.d.ts" />
import MindElixir from 'mind-elixir';
import mindElixirCss from 'mind-elixir/style.css?inline';
import mindmapNeutralCss from './mindmap.css?inline';
import {
  type MindMapCanvasController,
  type MountMindMapOptions,
  mountMindMapWithEngine,
} from './mindmap-adapter';

export const BUNDLED_MINDMAP_CSS = `${mindElixirCss}\n${mindmapNeutralCss}`;

export function mountBundledMindMapCanvas(
  container: HTMLElement,
  options: MountMindMapOptions,
): Promise<MindMapCanvasController> {
  return mountMindMapWithEngine(MindElixir, container, options);
}
