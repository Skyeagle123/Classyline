import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { sleepwear, inCollection, collectionLabel, CATEGORIES } from '../shared/categories.js';

test('sleepwear parents roll up explicit audiences without mixing adult and kids sections', () => {
  for (const audience of ['Women', 'Men', 'Boys', 'Girls']) {
    const p = { category: `Pajamas & Sleepwear — ${audience}` };
    assert.ok(CATEGORIES.includes(p.category));
    assert.equal(collectionLabel(`pajamas-sleepwear-${audience.toLowerCase()}`), p.category);
    assert.equal(inCollection(p, 'Pajamas'), true);
    assert.equal(inCollection(p, 'clothing'), true);
    assert.equal(inCollection(p, 'pajamas-sleepwear-kids'), ['Boys', 'Girls'].includes(audience));
    for (const other of ['Women', 'Men', 'Boys', 'Girls'])
      assert.equal(inCollection(p, `pajamas-sleepwear-${other.toLowerCase()}`), other === audience);
  }
  assert.equal(inCollection({ category: 'Pajamas' }, 'pajamas-sleepwear'), true);
  assert.equal(inCollection({ category: 'Pajamas' }, 'pajamas-sleepwear-women'), false);
  assert.equal(inCollection({ category: 'Tops', collections: ['Pajamas & Sleepwear — Girls'] }, 'pajamas-sleepwear-kids'), true);
  assert.equal(inCollection({ category: 'Pajamas & Sleepwear — Kids' }, 'pajamas-sleepwear'), true);
  assert.equal(sleepwear.length, 5);
});

test('sleepwear navigation shows three audiences with Boys and Girls nested only under Kids', async () => {
  const bundle = await build({ stdin: { contents: `import React from 'react'; import {renderToStaticMarkup as render} from 'react-dom/server'; import Category from './src/pages/Category.jsx'; export {React,render,Category};`, resolveDir: process.cwd(), loader: 'jsx' }, bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react','react-dom/server'] });
  const mod = {exports:{}};
  new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const {React, render, Category} = mod.exports;
  const page = slug => render(React.createElement(Category,{slug}));
  const parent = page('pajamas-sleepwear');
  for (const audience of ['women','men','kids']) assert.ok(parent.includes(`/category/pajamas-sleepwear-${audience}`));
  assert.ok(!parent.includes('/category/pajamas-sleepwear-boys'));
  const kids = page('pajamas-sleepwear-kids');
  for (const child of ['boys','girls']) assert.ok(kids.includes(`/category/pajamas-sleepwear-${child}`));
  assert.ok(kids.includes('All Kids'));
  const girls = page('pajamas-sleepwear-girls');
  assert.match(girls, /href="\/category\/pajamas-sleepwear-girls" class="navchip" aria-current="page"/);
  assert.ok(!page('knitwear').includes('Kids sleepwear sections'));
});
