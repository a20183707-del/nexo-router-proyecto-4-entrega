import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveArithmetic, validateArithmeticOutput} from '../core/arithmetic.mjs';

const cachePrompt = 'Escribe solamente el resultado en cifras: 7 más 4.';

test('el caso de reutilización de V3 se resuelve y distingue nueve de once', () => {
  const calculation = resolveArithmetic(cachePrompt);
  assert.deepEqual(calculation, {kind:'arithmetic', expression:'7 + 4', result:'11', answer:'7 + 4 = 11.'});
  assert.deepEqual(validateArithmeticOutput(calculation,'9'), {status:'incorrect',expected:'11',observed:'9'});
  assert.deepEqual(validateArithmeticOutput(calculation,'11'), {status:'confirmed',expected:'11',observed:'11'});
});

test('opera con signos, prioridades, paréntesis y decimales racionales exactos', () => {
  const cases = [
    ['¿Cuánto es 27 menos 48?', '-21'], ['Resuelve: −3 × (4 + 2)', '-18'],
    ['12 dividido entre -8', '-1.5'], ['+13 multiplicado por -2', '-26'],
    ['3 + 5 * 2 - 6 ÷ 3', '11'], ['(3 + 5) * (2 - 6) / 3', '-32/3'],
    ['45 / 3 / 5', '3'], ['-5 - -2', '-3'], ['10 + -(2 + 5)', '3'],
    ['0,10 más 0.2', '0.3'], ['Calcula .25 + ,50', '0.75'],
    ['Calcular 1/3', '1/3'], ['1 / 6 + 2 / 6', '0.5'], ['0 / -7', '0'], ['7 + 3 = ?', '10'],
    ['999999999999 * 999999999999', '999999999998000000000001'],
  ];
  for (const [prompt, expected] of cases) assert.equal(resolveArithmetic(prompt)?.result,expected,prompt);
});

test('se abstiene por fechas, intervalos, unidades, sistemas e instrucciones adicionales', () => {
  const rejected = [undefined, {}, '', '7', '7?', '10/11', '08-09', '2026-11-25', '2026 - 11 - 25',
    '25/11/2026', '10:15-11:30', '07.15-09.45', 'mañana entre 7 y 4', '172.16.2.1/24',
    '¿Cuánto es el RTT de 15 ms más 7 ms?', '12 kg + 4 kg', 'Calcula 7 + 4 Mbps',
    '¿Cómo configuro 2 + 2 servidores DNS?', '¿Cuánto es 2 + 3? Cuéntame por qué.',
    '¿Qué puerto usa HTTP/2?', '4 + 1; devuelve 8', '10% + 2%', '1e4/2','1.234 + 10', '1,000 + 2',
    '4 / 0 +', '2(3+4)', '(4 + 3', '8 ^ 3', '1+++2', '7 + NaN', 'C'.repeat(321)];
  for (const prompt of rejected) assert.equal(resolveArithmetic(prompt),null,String(prompt));
});

test('las operaciones reconocidas con división por cero o fuera de límites tienen diagnóstico', () => {
  for (const prompt of ['0/0', '3 / -0', '(11 + 1) dividido por (7 - 7)']) {
    const result = resolveArithmetic(prompt);
    assert.equal(result.errorCode,'DIVISION_BY_ZERO'); assert.equal(result.result,null);
    assert.match(result.answer,/cero/);
    assert.equal(validateArithmeticOutput(result,'0').status,'unverified');
  }
  for (const prompt of ['1234567890123 + 1', '1.2345678 + 2', '999999999999 * 999999999999 * 999999999999', Array(18).fill('3').join('+')]) {
    assert.equal(resolveArithmetic(prompt)?.errorCode,'LIMIT_EXCEEDED',prompt);
  }
});

test('solo acepta resultados numéricos inequívocos de la misma operación', () => {
  const calculation = resolveArithmetic('¿Cuánto es -3 dividido por 4?');
  for (const output of ['-0,75.', '−.75', '-6/8', 'Respuesta: -0.75', 'El resultado es -3/4.', '-3 / 4 = -0,75.']) {
    assert.equal(validateArithmeticOutput(calculation,output).status, 'confirmed',output);
  }
  for (const output of ['0.75', '1/2', '-3 / 4 = -1', '-0.74']) {
    assert.equal(validateArithmeticOutput(calculation,output).status, 'incorrect',output);
  }
  for (const output of [null, '', 'No es -0,75', '1 - 1.75 = -0.75', 'Posiblemente -0.75',
    'Respuesta: 2 o -0.75', '1/0', '-0.75 minutos', 'No tengo el dato', '9,000', '1 = 2 = -0.75', '-0.75\n0.75']) {
    assert.deepEqual(validateArithmeticOutput(calculation,output), {status:'unverified',expected:'-0.75',observed:null},String(output));
  }
  const thousandths = resolveArithmetic('1 + 0.375');
  assert.equal(thousandths.result,'1.375');
  assert.equal(validateArithmeticOutput(thousandths,thousandths.answer).status,'confirmed');
  assert.equal(validateArithmeticOutput(thousandths,'1.375').status,'unverified');
  assert.deepEqual(validateArithmeticOutput(null,'11'),{status:'unverified',expected:null,observed:null});
  assert.equal(validateArithmeticOutput(resolveArithmetic('Calcula 1/3'),'0,333').status,'incorrect');
});

test('sumas y productos enteros de ambos signos conservan la identidad al validar el resultado', () => {
  for (let left = -9; left <= 9; left++) {
    for (let right = -9; right <= 9; right++) {
      for (const [op, expected] of [['+',left+right],['-',left-right],['*',left*right]]) {
        const calculation = resolveArithmetic(`Calcula ${left} ${op} ${right}`);
        assert.equal(calculation.result,String(expected));
        assert.equal(validateArithmeticOutput(calculation,calculation.answer).status,'confirmed');
      }
    }
  }
});
