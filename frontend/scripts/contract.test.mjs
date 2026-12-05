import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validate } from '../src/validation.js';
import { validResult, predict } from '../src/api.js';
const schema = JSON.parse(await readFile(new URL('../../shared/client-input.schema.json', import.meta.url)));
const demo = JSON.parse(await readFile(new URL('../../shared/demo-client.json', import.meta.url)));
test('demo matches shared schema', () => assert.deepEqual(validate(demo, schema), {}));
test('required', () => assert.equal(Object.keys(validate({}, schema)).length, 3));
test('bounds and types', () => { for (const Age of [18, 100])
    assert.deepEqual(validate({ ...demo, Age }, schema), {}); for (const Age of [17, 101, 42.5, '42'])
    assert.ok(validate({ ...demo, Age }, schema).Age); assert.ok(validate({ ...demo, Previously_Insured: true }, schema).Previously_Insured); assert.ok(validate({ ...demo, Vehicle_Damage: 'Да' }, schema).Vehicle_Damage); });
test('response contract', () => { assert.ok(validResult({ score: 0.6, prediction: 1, model_version: 'v1' })); assert.ok(!validResult({ score: 1.2, prediction: 0, model_version: 'v1' })); assert.ok(!validResult({ score: 0.4, prediction: '0', model_version: 'v1' })); });
test('request contains exact body, response class not recalculated', async () => { const old = globalThis.fetch; globalThis.fetch = async (url, options) => { assert.equal(url, 'https://example.test/api/predict'); assert.equal(options.method, 'POST'); assert.deepEqual(JSON.parse(options.body), demo); return new Response(JSON.stringify({ score: 0.6, prediction: 1, model_version: 'v1' }), { status: 200 }); }; try {
    assert.equal((await predict(demo, { mode: 'api', apiBaseUrl: 'https://example.test/' })).prediction, 1);
}
finally {
    globalThis.fetch = old;
} });

test('HTTP errors preserve status and field details', async () => {
    const old = globalThis.fetch;
    try {
        for (const [status, code] of [[422,'invalid_input'],[503,'model_unavailable'],[500,'internal_error']]) {
            globalThis.fetch = async () => new Response(JSON.stringify({error:{code,message:'Сообщение',fields: status===422?[{field:'Age',message:'Укажите возраст'}]:[]}}),{status});
            await assert.rejects(predict(demo,{mode:'api',apiBaseUrl:''}),e=>e.status===status && e.message==='Сообщение' && e.fields.length===(status===422?1:0));
        }
        globalThis.fetch = async () => { throw new TypeError('network'); };
        await assert.rejects(predict(demo,{mode:'api'}),e=>e.status===0);
        globalThis.fetch = async () => new Response('{"score":2,"prediction":1,"model_version":"v1"}',{status:200});
        await assert.rejects(predict(demo,{mode:'api'}),e=>e.status===502);
    } finally { globalThis.fetch = old; }
});
test('real HTTP request against temporary contract fixture', async () => {
    const {createServer}=await import('node:http');
    const expected={score:0.7469023163926916,prediction:1,model_version:'v1'};
    const server=createServer(async(req,res)=>{
        let body=''; for await(const chunk of req) body+=chunk;
        if(req.url!=='/api/predict'||req.method!=='POST'||req.headers['content-type']!=='application/json'||JSON.stringify(JSON.parse(body))!==JSON.stringify(demo)){res.writeHead(422);res.end();return;}
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(expected));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {assert.deepEqual(await predict(demo,{mode:'api',apiBaseUrl:`http://127.0.0.1:${server.address().port}`}),expected);}
    finally {await new Promise(resolve=>server.close(resolve));}
});
