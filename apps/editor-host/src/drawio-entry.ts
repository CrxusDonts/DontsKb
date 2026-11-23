import {
  DIAGRAM_EMBED_URL,
  diagramMessage,
  diagramPng,
  validateDiagramXml,
} from '../../web/src/features/diagrams/diagram-protocol';

const emptyDiagram = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';
const origin = new URL(DIAGRAM_EMBED_URL).origin;
const pngLimit = 6 * 1024 * 1024;
const frame = document.querySelector<HTMLIFrameElement>('#canvas');
if (!frame) throw new Error('Draw.io canvas is missing.');
const canvas = frame;

const host = window as unknown as {
  dontskbDrawioOpen: (source: unknown) => void;
  webkit?: { messageHandlers: { drawio?: { postMessage: (message: string) => void } } };
};
let phase: 'idle' | 'loading' | 'editing' | 'exporting' | 'exported' = 'idle';
let xml = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;

function emit(type: string, fields: Record<string, unknown> = {}) {
  host.webkit?.messageHandlers.drawio?.postMessage(JSON.stringify({ type, ...fields }));
}

function send(message: object) {
  canvas.contentWindow?.postMessage(JSON.stringify(message), origin);
}

function acknowledge() {
  clearTimeout(timer);
  timer = undefined;
}

function fail(message: string) {
  acknowledge();
  if (phase === 'exporting') phase = 'editing';
  emit('error', { message });
}

function expectResponse() {
  acknowledge();
  timer = setTimeout(() => fail('图表编辑器响应超时，请重试。'), 30_000);
}

host.dontskbDrawioOpen = source => {
  if (phase !== 'idle') return;
  try {
    xml = validateDiagramXml(source == null ? emptyDiagram : source);
    phase = 'loading';
    canvas.src = DIAGRAM_EMBED_URL;
    expectResponse();
  } catch {
    fail('无法打开图表源文件。');
  }
};

window.addEventListener('message', event => {
  const message = diagramMessage(event, canvas.contentWindow, origin);
  if (!message) return;
  try {
    if (message.event === 'init' && phase === 'loading') {
      acknowledge();
      phase = 'editing';
      send({ action: 'load', xml, autosave: 1 });
      emit('canvasReady');
    } else if (message.event === 'autosave' && phase === 'editing') {
      xml = validateDiagramXml(message.xml);
      dirty = true;
      emit('dirty');
    } else if (message.event === 'save' && phase === 'editing') {
      xml = validateDiagramXml(message.xml);
      dirty = true;
      phase = 'exporting';
      emit('exporting');
      send({ action: 'export', xml, format: 'png' });
      expectResponse();
    } else if (message.event === 'export' && phase === 'exporting') {
      const png = diagramPng(message.data);
      if (png.size > pngLimit) throw new Error('图表预览超过 6 MiB。');
      acknowledge();
      phase = 'exported';
      emit('exported', { xml, png: message.data });
    } else if (message.event === 'exit' && phase === 'editing') {
      emit('exit', { modified: dirty || message.modified === true });
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : '图表数据无效。');
  }
});

emit('ready');
