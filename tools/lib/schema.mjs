// 基盤と同じ JSON Schema（schemas/*.schema.json）で検証する。手書きの確認だけに頼らない。
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {ROOT} from './common.mjs';

const ajv = new Ajv2020({allErrors: true, strict: false});
addFormats(ajv);
const cache = {};

/** 違反の一覧（日本語の前置き付き）。問題なければ空配列 */
export function schemaErrors(name, data) {
  cache[name] ??= ajv.compile(JSON.parse(readFileSync(join(ROOT, 'schemas', `${name}.schema.json`), 'utf8')));
  const v = cache[name];
  if (v(data)) return [];
  return v.errors.map((e) => `${name}.schema.json: ${e.instancePath || '(全体)'} ${e.message}${e.params?.additionalProperty ? `（${e.params.additionalProperty}）` : ''}`);
}
