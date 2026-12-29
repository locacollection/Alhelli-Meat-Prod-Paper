import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readMode,recipeMatches,workflow} from '../lib/appearance-flow.ts';
test('Shift default and saved theme choices',()=>{
  assert.equal(readMode(null),'shift');
  assert.equal(readMode('shift'),'shift');
  assert.equal(readMode('pulse'),'pulse');
  assert.equal(readMode('classic'),'classic');
});
test('Both layouts retain every stage in the intended order',()=>{
  assert.deepEqual(workflow(false).map(s=>s.key),['details','scan','review','summary']);
  assert.deepEqual(workflow(true).map(s=>s.key),['scan','review','details','summary']);
});
test('Recipe lookup matches input, output and name',()=>{
  const recipe={name:'Pakistani Beef',issue:{code:'6777'},outputs:[{code:'6780'}]};
  for(const q of ['','  BEEF ','6777','6780']) assert.ok(recipeMatches(recipe,q));
  assert.equal(recipeMatches(recipe,'5876'),false);
});
