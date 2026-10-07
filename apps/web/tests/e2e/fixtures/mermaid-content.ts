import type { EditorDocument } from '@dontskb/editor';

const code = (blockId: string, text: string) => ({
  type: 'codeBlock' as const,
  attrs: { blockId, language: 'mermaid' },
  content: [{ type: 'text' as const, text }],
});
export const mermaidContent: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'before-diagram' }, content: [{ type: 'text', text: 'Mermaid 渲染检查' }] },
    code(
      'diagram-flow',
      'flowchart TB\n  Web["浏览器中的 Web 应用<br/>React · Tiptap"] --> API["NestJS API"]\n  subgraph Server["自托管服务 · Docker Compose"]\n    API --> DB[("PostgreSQL 数据库")]\n  end\n  Web -->|"签名 GET / PUT"| S3[("私有 S3 / MinIO Bucket")]',
    ),
    code(
      'diagram-sequence',
      'sequenceDiagram\n  participant 用户\n  participant 服务\n  用户->>服务: 保存文档\n  服务-->>用户: 已保存',
    ),
    code('diagram-small', 'flowchart TB\n  A[开始] --> B[完成]'),
    code(
      'diagram-tall',
      'flowchart TB\n  A[主 Conversation] --> B[generation Task]\n  B --> C[工具调用]\n  C --> D[子 Conversation]\n  D --> E[子 generation Task]\n  E --> F[读取材料]\n  F --> G[整理结果]\n  G --> H[返回工具结果]\n  H --> I[保存检查点]\n  I --> J[继续执行]\n  J --> K[验收结果]\n  K --> L[完成]',
    ),
    code(
      'diagram-wide',
      'flowchart LR\n  A[受理输入] --> B[读取上下文] --> C[请求模型] --> D[检查工具] --> E[执行工具] --> F[保存结果] --> G[继续推理] --> H[完成提交]',
    ),
    code('diagram-invalid', 'flowchart LR\n A[broken'),
    { type: 'paragraph', attrs: { blockId: 'after-diagram' }, content: [{ type: 'text', text: '图表之后的正文' }] },
  ],
};
