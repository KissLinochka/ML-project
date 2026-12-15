
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validResult, predict } from '../src/api.js';
import { validate } from '../src/validation.js';

const schema = JSON.parse(await readFile(
  new URL('../../shared/client-input.schema.json', import.meta.url)
));
const demo = JSON.parse(await readFile(
  new URL('../../shared/demo-client.json', import.meta.url)
));

// Проверка граничных значений возраста.
test('Отклонение отрицательного возраста, нуля и значения выше границы', () => {
  for (const age of [-1, 0, 150]) {
    assert.ok(validate({ ...demo, Age: age }, schema).Age);
  }
});

// Проверка крайних допустимых значений оценки модели.
test('Допустимые граничные значения Score: 0 и 1', () => {
  for (const score of [0, 1]) {
    assert.ok(validResult({
      score, prediction: 1, model_version: 'v1'
    }));
  }
});

// Проверка некорректного JSON в успешном HTTP-ответе.
test('Обработка некорректного JSON в ответе сервера', async () => {
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response('not-json', { status: 200 });

    await assert.rejects(
      predict(demo, { mode: 'api', apiBaseUrl: '' }),
      error => error.status === 502
    );
  } finally {
    globalThis.fetch = oldFetch;
  }
});

// Проверка тайм-аута запроса.
test('Обработка тайм-аута запроса', async () => {
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener(
          'abort',
          () => reject(new Error('Aborted')),
          { once: true }
        );
      });

    await assert.rejects(
      predict(demo, { mode: 'api', timeoutMs: 20 }),
      error => error.status === 0
    );
  } finally {
    globalThis.fetch = oldFetch;
  }
});
