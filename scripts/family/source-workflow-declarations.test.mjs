import assert from 'node:assert/strict';
import test from 'node:test';
import { checkedDeclarationVariants } from './source-workflow-declarations.mjs';
const remove={symbol:'collectionsApi.ratePlace',method:'DELETE',route_expression:'`${base}/places/${pid}/rating`'};
const save={...remove,method:'PUT'};
const rows=[{...remove,file:'client/src/api/collections.ts'},{...save,file:'client/src/api/collections.ts'}];
test('accepts the two exact rating branches, independent of enumeration order',()=>{
  assert.equal(checkedDeclarationVariants(rows,[save,remove]),rows);
});
test('an ambiguous API property cannot silently choose a branch',()=>{
  assert.throws(()=>checkedDeclarationVariants(rows));
  assert.throws(()=>checkedDeclarationVariants(rows,[save]));
});
test('missing, extra, duplicated and changed branches refuse qualification',()=>{
  for(const actual of [[rows[0]], [...rows,{...save,method:'POST'}], [rows[0],rows[0]]])
    assert.throws(()=>checkedDeclarationVariants(actual,[save,remove]));
  for(const declared of [[save,save],[save,{...remove,route_expression:'other'}]])
    assert.throws(()=>checkedDeclarationVariants(rows,declared));
});
test('unambiguous legacy declarations retain their exact-one contract',()=>{
  assert.deepEqual(checkedDeclarationVariants([rows[0]]),[rows[0]]);
  assert.throws(()=>checkedDeclarationVariants([]));
});

const send={symbol:'collabApi.sendMessage',method:'POST',route_expression:'`/trips/${tripId}/collab/messages`'};
const sends=[{...send,via:'multipart'},{...send}];
test('same-route attachment and ordinary client sends require distinct transport variants',()=>{
  assert.equal(checkedDeclarationVariants(sends,[{...send,via:'api_client'},{...send,via:'multipart'}]),sends);
});
test('method and URL alone cannot qualify two different send branches',()=>{
  assert.throws(()=>checkedDeclarationVariants(sends));
  assert.throws(()=>checkedDeclarationVariants(sends,[send,send]));
});
test('changed or duplicated send transports cannot replace the reviewed branch',()=>{
  const variants=[{...send,via:'api_client'},{...send,via:'multipart'}];
  for(const actual of [[{...send},{...send}], [{...send,via:'multipart'},{...send,via:'multipart'}],
    [{...send},{...send,via:'other'}]]) assert.throws(()=>checkedDeclarationVariants(actual,variants));
});
test('transport variants keep a closed reviewed shape',()=>{
  for(const via of ['json','',null])
    assert.throws(()=>checkedDeclarationVariants(sends,[{...send,via},{...send,via:'multipart'}]));
  assert.throws(()=>checkedDeclarationVariants(sends,[{...send,via:'api_client',ignore:true},{...send,via:'multipart'}]));
});

const detail={symbol:'toursApi.detail',method:'GET',route_expression:'`/trips/${tripId}/tours/${placeId}`'};
const details=[{...detail,line:484},{...detail,line:485}];
test('same-transport detail requests require exact source call locations',()=>{
  assert.equal(checkedDeclarationVariants(details,details),details);
  assert.throws(()=>checkedDeclarationVariants(details,[detail,detail]));
});
test('moving or duplicating an explicitly reviewed source call refuses coverage',()=>{
  for(const changed of [[{...detail,line:483},details[1]],[details[0],details[0]]])
    assert.throws(()=>checkedDeclarationVariants(details,changed));
});
test('source location variants remain closed and use positive integer lines',()=>{
  for(const line of [0,-1,1.5,'484',null])
    assert.throws(()=>checkedDeclarationVariants(details,[{...detail,line},details[1]]));
  assert.throws(()=>checkedDeclarationVariants(details,[{...details[0],ignore:true},details[1]]));
});
test('different selectors cannot qualify one request twice while leaving another unreviewed',()=>{
  const mixed=[details[0],{...detail,method:'POST',line:485}];
  assert.throws(()=>checkedDeclarationVariants(mixed,[details[0],{...detail,via:'api_client'}]));
});
