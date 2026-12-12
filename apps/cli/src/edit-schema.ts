import type { ApiSchemas } from '@dontskb/sdk';
import { contentEditComponents } from './content-schema.generated.js';
import { CliError } from './errors.js';
import { componentName, referencedComponents } from './schema-references.js';

const schemas = new Map<string, unknown>(Object.entries(contentEditComponents.schemas));
const operations = new Map<string, string>(
  Object.entries(contentEditComponents.schemas.ContentEditOperation.discriminator.mapping),
);
const operationNames = [...operations.keys()].join('、');

export function editSchema(operation?: string) {
  const protocol = 'java-content-edits-v1';
  if (operation === undefined) {
    return {
      protocol,
      plan: { $ref: '#/components/schemas/ContentEditPlan' },
      commit: { $ref: '#/components/schemas/ContentEditCommitRequest' },
      components: contentEditComponents,
    };
  }
  const ref = operations.get(operation);
  if (!ref) throw new CliError('usage', '未知编辑操作。', { nextAction: '可选操作有 ' + operationNames });
  return { protocol, operation: { $ref: ref }, components: referencedComponents(schemas, [componentName(ref)]) };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

interface Issue {
  path: string;
  reason: string;
  operation?: string;
}

// Paths contain only public property names and array indices. Never echo user text or unknown keys.
function issue(value: unknown, definition: unknown, path = '', depth = 0): Issue | undefined {
  const invalid = (reason: string) => ({ path, reason });
  const field = (name: string) => (path ? path + '.' + name : name);
  if (depth > 512 || !object(definition)) return invalid('结构过深或缺少定义');
  if (typeof definition.$ref === 'string')
    return issue(value, schemas.get(componentName(definition.$ref)), path, depth + 1);
  if (definition === schemas.get('ContentEditOperation')) {
    const type = object(value) ? value.type : undefined;
    const ref = typeof type === 'string' ? operations.get(type) : undefined;
    if (typeof type !== 'string' || !ref) return { path: field('type'), reason: '可选操作有 ' + operationNames };
    const problem = issue(value, schemas.get(componentName(ref)), path, depth + 1);
    return problem && { ...problem, operation: type };
  }
  const matches = (child: unknown) => !issue(value, child, path, depth + 1);
  if (definition.not && matches(definition.not)) return invalid('字段组合冲突');
  if (Array.isArray(definition.oneOf) && definition.oneOf.filter(matches).length !== 1)
    return invalid('需要且只能满足一种字段组合');
  if (Array.isArray(definition.anyOf) && !definition.anyOf.some(matches)) return invalid('字段组合无效');
  if (Array.isArray(definition.allOf) && !definition.allOf.every(matches)) return invalid('字段组合不完整');
  if ('const' in definition && definition.const !== value) return invalid('固定值不匹配');
  if (Array.isArray(definition.enum) && !definition.enum.includes(value)) return invalid('不在允许值中');
  if (definition.type) {
    const types = Array.isArray(definition.type) ? definition.type : [definition.type];
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    if (!types.includes(actual) && !(types.includes('integer') && Number.isSafeInteger(value)))
      return invalid('需要 ' + types.join(' 或 '));
  }
  if (typeof value === 'string') {
    if (typeof definition.minLength === 'number' && [...value].length < definition.minLength)
      return invalid('字符数至少为 ' + definition.minLength);
    if (typeof definition.maxLength === 'number' && [...value].length > definition.maxLength)
      return invalid('字符数最多为 ' + definition.maxLength);
    if (typeof definition.pattern === 'string' && !new RegExp(definition.pattern).test(value))
      return invalid('格式不符合约定');
    if (definition.format === 'uuid' && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
      return invalid('需要 UUID');
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return invalid('需要有限数值');
    if (typeof definition.minimum === 'number' && value < definition.minimum)
      return invalid('最小值为 ' + definition.minimum);
    if (typeof definition.maximum === 'number' && value > definition.maximum)
      return invalid('最大值为 ' + definition.maximum);
  }
  if (Array.isArray(value)) {
    if (typeof definition.minItems === 'number' && value.length < definition.minItems) return invalid('项目过少');
    if (typeof definition.maxItems === 'number' && value.length > definition.maxItems) return invalid('项目过多');
    if (definition.items) {
      for (const [index, child] of value.entries()) {
        const problem = issue(child, definition.items, path + '[' + index + ']', depth + 1);
        if (problem) return problem;
      }
    }
  }
  if (object(value)) {
    if (Array.isArray(definition.required)) {
      for (const name of definition.required) {
        if (!Object.hasOwn(value, name)) return { path: field(name), reason: '缺少必填字段' };
      }
    }
    const properties = object(definition.properties) ? definition.properties : {};
    for (const [key, child] of Object.entries(value)) {
      const known = Object.hasOwn(properties, key);
      const spec = known ? properties[key] : definition.additionalProperties;
      if (spec === false) return invalid('含不支持的字段');
      if (object(spec)) {
        const problem = issue(child, spec, known ? field(key) : path, depth + 1);
        if (problem) return problem;
      }
    }
  }
}

export function validatePlan(value: unknown): ApiSchemas['ContentEditPlan'] {
  if (Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') > 8 * 1024 * 1024) throw new Error('计划最多8MiB。');
  const problem = issue(value, schemas.get('ContentEditPlan'));
  if (problem) {
    const path = problem.path || 'plan';
    const option = problem.operation ? ' --operation ' + problem.operation : '';
    throw new CliError('usage', path + ' ' + problem.reason + '。', {
      extra: { path },
      nextAction: 'dontskb schema edits' + option,
    });
  }
  const plan = structuredClone(value) as ApiSchemas['ContentEditPlan'];
  if (!plan.operations.length && plan.title == null) throw new Error('计划需要至少一个操作或标题变更。');
  return plan;
}

export function previewFor(value: unknown, documentId: string, plan: ApiSchemas['ContentEditPlan']) {
  if (issue(value, schemas.get('ContentEditPreview'))) throw new Error('服务器预览不符合公开 schema。');
  const preview = value as ApiSchemas['ContentEditPreview'];
  if (
    preview.documentId !== documentId ||
    preview.baseRevision !== plan.baseRevision ||
    preview.operationId !== plan.operationId
  )
    throw new Error('预览与计划不一致。');
  return structuredClone(preview);
}
