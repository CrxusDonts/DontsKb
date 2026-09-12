import type { EditorDocument } from '@dontskb/editor';
export const syntaxSamples = [
  [
    'typescript',
    '// 保存一份笔记\nconst greeting: string = "你好，世界";\nfunction saveNote(count: number) {\n  return { title: greeting, count: 42, ready: true };\n}',
  ],
  ['python', '# 一个简单的函数\ndef greet(name):\n    return f"Hello, {name}"'],
  ['kotlin', 'fun main() {\n    val name = "DontsKb"\n    println(name)\n}'],
  ['yaml', 'services:\n  api:\n    image: "node:22"\n    ports: [3000]\n    restart: true'],
  ['dockerfile', 'FROM node:22\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node", "server.js"]'],
  ['html', '<!-- 示例 -->\n<section class="note">\n  <h1>标题</h1>\n</section>'],
  ['go', 'package main\nfunc main() {\n    println("hello")\n}'],
  ['protobuf', 'syntax = "proto3";\nmessage Note {\n  string title = 1;\n}'],
  ['diff', '- const enabled = false;\n+ const enabled = true;'],
  ['mermaid', 'flowchart LR\n%% 工作区内容\nA["页面"] --> B["保存"]'],
] as const;
export const syntaxContent: EditorDocument = {
  type: 'doc',
  content: syntaxSamples.map(([language, text]) => ({
    type: 'codeBlock',
    attrs: { blockId: `syntax-${language}`, language },
    content: [{ type: 'text', text }],
  })),
};
