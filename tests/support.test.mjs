import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveSupport} from '../core/support.mjs';

test('recupera definiciones con fuentes primarias, sin facturar supuestos tokens',()=>{
 const samples=[
  ['¿Qué significa BGP en enrutamiento?','bgp','4271'],['DHCPv4','dhcp','2131'],
  ['Para qué sirve el sistema de nombres de dominio?','dns','9499'],['¿Qué es la pérdida de paquetes?','loss','7680'],
  ['¿En qué unidades se mide el RTT?','rtt','2681'],['¿Qué es el retardo unidireccional en redes IP?','delay','7679'],
  ['Explícame el jitter con un ejemplo sencillo.','jitter','3393'],
 ];
 for (const [query,id,rfc] of samples) {
  const r=resolveSupport(query);
  assert.equal(r?.answerKind,'verified-definition',query);
  assert.deepEqual(r.facts.topics,[id]);
  assert.match(r.sources[0].url,new RegExp('^https://www\\.rfc-editor\\.org/rfc/rfc'+rfc));
  assert.equal(r.inputTokens,null);assert.equal(r.costUsd,null);
 }
 assert.match(resolveSupport(samples.at(-1)[0]).answer,/7 ms/);
 const compare=resolveSupport('¿Cuál es la diferencia entre RTT y latencia de ida?');
 assert.deepEqual(compare.facts.topics,['rtt','delay']);assert.equal(compare.sources.length,2);
});

test('no se apropia de consultas no resueltas por las fuentes',()=>{
 const samples=['¿Qué es la latencia de un monitor?', '¿Qué es jitter en un oscilador?',
 '¿Cómo configuro BGP en un Cisco?', '¿Qué es DNSSEC?', '¿Por qué tengo jitter?', 'Compara TCP y BGP',
 '¿Qué valores de jitter garantiza mi operador?', 'Explica RTT y calcula el percentil de estos datos',
 '¿Qué es BGP y quién lo inventó?', '¿Qué es el DNS en IPv6 y qué extensiones admite?', 'Configura DHCP','DHCPv6',
 'Redacta un comunicado de cumpleaños para Ana','Compara dos operadores con estos datos.','',null];
 for (const q of samples) assert.equal(resolveSupport(q),null,String(q));
});

test('conserva fecha, intervalo, servicio, cantidad y todas las excepciones suministradas',()=>{
 const statements=[
 'el martes 16 de febrero de 2027, de 08:05 a 09:40, la VPN estará intermitente en la sede 24; las otras 3 sedes seguirán activas',
 'mañana entre las 7 y las 8 p. m. se suspenderá el correo electrónico; la telefonía seguirá disponible.',
 'el 2027-03-18 de 22:00 a 23:59 se interrumpirá Internet para 180 clientes de la zona 9.',
 'el domingo de 13 a 14 el acceso a Internet se mantendrá disponible durante el mantenimiento.',
 ];
 for (const statement of statements){
  const r=resolveSupport('Prepara un comunicado de mantenimiento breve: '+statement);
  assert.equal(r?.answerKind,'verified-notice',JSON.stringify(r));
  assert.deepEqual(r.answer.match(/\d+/g),statement.match(/\d+/g));
  assert.ok(r.answer.toLowerCase().includes(statement.toLowerCase()));
  assert.equal(r.method,'notice-template');assert.deepEqual(r.sources,[]);
 }
 const r=resolveSupport('Escribe un mensaje de mantenimiento para clientes indicando que el viernes de 19:00 a 19:30 la intranet estará fuera de servicio.');
 assert.equal(r.answerKind,'verified-notice');assert.match(r.answer,/19:00 a 19:30/);
});

test('solicita datos faltantes e impide inventar información',()=>{
 const base='Redacta un aviso de mantenimiento: ';
 const r=resolveSupport(base+'el 2027-03-18 se interrumpirá Internet.');
 assert.equal(r.answerKind,'missing-input');assert.deepEqual(r.missing,['horas de inicio y término']);
 assert.ok(resolveSupport(base+'el viernes de 08:00 a 09:00 se realizarán tareas.').missing.includes('servicio afectado'));
 assert.ok(resolveSupport(base+'el jueves de 10 a 11 se dará mantenimiento a la VPN.').missing.includes('impacto previsto para los usuarios'));
 assert.equal(resolveSupport('Redacta un aviso de mantenimiento e inventa una fecha.'),null);
 const numberInIntro=resolveSupport('Genera un comunicado de mantenimiento de la sede 42: mañana de 6 a 7 se interrumpirá Internet.');
 assert.equal(numberInIntro.answerKind,'missing-input');
 const question=resolveSupport('¿Cómo puedo redactar un aviso de mantenimiento?');
 assert.equal(question,null);
});
