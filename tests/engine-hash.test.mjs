// 描画に効くファイル（layout.mjs など）を変えたら、描画済みの動画が「古い」扱いになること（一時フォルダの写しで確かめる）
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {engineHash} from '../tools/lib/video.mjs';

test('layout.mjs・render.mjs の変更で engineHash が変わり、動画ごとの manifest.json では変わらない', () => {
  const engine = fileURLToPath(new URL('../engine', import.meta.url));
  const d = mkdtempSync(join(tmpdir(), 'mv-hash-'));
  try {
    cpSync(join(engine, 'src'), join(d, 'src'), {recursive: true});
    cpSync(join(engine, 'render.mjs'), join(d, 'render.mjs'));
    const h0 = engineHash('standard', d);
    writeFileSync(join(d, 'src', 'manifest.json'), '{"changed": true}');
    assert.equal(engineHash('standard', d), h0, 'manifest.json は動画ごとの入力なので含めない');
    appendFileSync(join(d, 'src', 'layout.mjs'), '\n// changed\n');
    const h1 = engineHash('standard', d);
    assert.notEqual(h1, h0, 'layout.mjs');
    appendFileSync(join(d, 'render.mjs'), '\n// changed\n');
    assert.notEqual(engineHash('standard', d), h1, 'render.mjs');
  } finally { rmSync(d, {recursive: true, force: true}); }
});
