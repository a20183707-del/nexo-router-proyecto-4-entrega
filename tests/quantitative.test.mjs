import test from "node:test";
import assert from "node:assert/strict";
import {classify, runDemo} from "../core/engine.mjs";

const run = prompt => runDemo(prompt);
const almost = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test("Regresión R05 ya conocida: SLA comparados bajo un mes de 30 días", () => {
  const r = run("Un proveedor ofrece 99,5 % de disponibilidad y otro 99,9 %. Calcula la indisponibilidad mensual esperada y recomienda uno para una clínica.");
  assert.equal(r.tier, "premium");
  assert.equal(r.queryType,"reasoning");
  assert.equal(r.answerKind, "calculation");
  assert.equal(r.calculation.windowMinutes, 43200);
  almost(r.calculation.offers[0].downtimeMinutes,216);
  almost(r.calculation.offers[1].downtimeMinutes,43.2);
  almost(r.calculation.differenceMinutes,172.8);
  assert.match(r.answer,/límite correspondiente al SLA/);
  assert.equal(r.costBasis,"counterfactual");
  assert.equal(r.billedUsd,0);
  assert.ok(r.costUsd>0);
});

test("El motor admite tres propuestas, conserva el orden y reconoce empates", () => {
  const r = run("Compara la disponibilidad mensual con SLA de 99,9 %, 98 % y 99,9 %.");
  assert.deepEqual(r.calculation.offers.map(o=>o.availabilityPct), [99.9,98,99.9]);
  almost(r.calculation.differenceMinutes,820.8);
  const tie = run("Compara 99,9 % y 99,9 % de disponibilidad mensual.");
  almost(tie.calculation.differenceMinutes,0);
  assert.match(tie.answer,/mismo tiempo/);
});

test("Ventana de calendario explícita y límites de 0 % y 100 %", () => {
  const r = run("Calcula los minutos de caída con 99.9 % de disponibilidad en 31 días.");
  almost(r.calculation.offers[0].downtimeMinutes,44.64);
  const extremes = run("Compara 0 % y 100 % de disponibilidad semanal.");
  assert.deepEqual(extremes.calculation.offers.map(o=>o.downtimeMinutes),[10080,0]);
});

test("Disponibilidad observada distingue ventana y tiempo real de caída, incluso con orden inverso", () => {
  for (const prompt of ["Calcula la disponibilidad en 30 días con 120 min de caída.", "Calcula la disponibilidad si hubo una caída de 2 horas en 30 días."]) {
    const r = run(prompt);
    assert.equal(r.calculation.type, "observed-availability");
    assert.equal(r.calculation.outageMinutes, 120);
    almost(r.calculation.availabilityPct,99.72222222222223);
  }
});

test("Transferencia decimal, eficiencia declarada, comparación entre tasas y byte frente a bit", () => {
  const r = run("¿Cuánto tiempo tarda en transferir 1,5 GB a 100 Mbps o 10 MB/s con una eficiencia de 80 %?");
  assert.deepEqual(r.calculation.rates,[{rateBps:100000000,seconds:150},{rateBps:80000000,seconds:187.5}]);
  assert.equal(r.calculation.sizeBits,12_000_000_000);
  assert.equal(r.calculation.efficiencyPct,80);
  assert.match(r.answer,/2,5 min/);
});

test("Prefijos binarios y grupos de miles inequívocos en español o inglés", () => {
  for (const size of ["1.024,5", "1 024,5", "1\u202f024,5", "1,024.5"]) {
    const r = run(`¿Cuánto tarda en descargar ${size} MB a 100 Mbit/s?`);
    almost(r.calculation.rates[0].seconds,81.96);
  }
  almost(run("Estima el tiempo para transferir 1 GiB a 80 Mbit/s.").calculation.rates[0].seconds,107.3741824);
  assert.equal(run("Calcula el tiempo para descargar 80 Mb a 10 Mbps.").calculation.rates[0].seconds,8);
});

test("FSPL y presupuesto numérico, margen, pérdidas adicionales y sensibilidad con signo", () => {
  const free = run("Calcula la pérdida de espacio libre para 6 GHz a 10 km.");
  almost(free.calculation.fsplDb,128.01080822955623);
  const equivalent = run("Calcula FSPL con 6000 MHz y 10000 m.");
  almost(equivalent.calculation.fsplDb,free.calculation.fsplDb);
  const budget = run("Calcula presupuesto de enlace y margen a 10 km y 6 GHz con Ptx=20 dBm, Gtx=25 dBi, Grx=25 dBi, pérdidas adicionales=2 dB y sensibilidad=−85 dBm.");
  almost(budget.calculation.rxDbm,-60.01080822955623);
  almost(budget.calculation.marginDb,24.989191770443767);
});

for (const q of [
  "Calcula la indisponibilidad para un SLA de 99,9 %.",
  "Calcula la indisponibilidad mensual con un SLA de 101 %.",
  "Calcula la indisponibilidad mensual a partir de un 0,1 % de indisponibilidad.",
  "Calcula la disponibilidad si hubo 45 días de caída en 30 días.",
  "Calcula la disponibilidad en paralelo con 99,9 % y 99,5 % en un mes.",
  "Calcula la indisponibilidad de febrero con 99,9 % de disponibilidad.",
  "¿Cuánto tiempo tarda en transferir 3 GB?",
  "¿Cuánto tiempo tarda en transferir 3 GB a -5 Mbps?",
  "Calcula el tiempo de descarga de 1 GB a 25 Mbps con una eficiencia de 110 %.",
  "¿Cuánto tarda en descargar 2 GB a 800 euros?",
  "Calcula el presupuesto de enlace y margen con 10 km a 6 GHz y Ptx=20 dBm.",
  "Calcula FSPL a 0 GHz y 2 km.",
]) {
  test("Solicita datos válidos: " + q, () => {
    const r = run(q);
    assert.equal(r.answerKind, "missing-input");
    assert.equal(r.calculation,undefined);
    assert.ok(r.answer.length>25);
  });
}

for (const q of [
  "¿Qué es la disponibilidad mensual de un SLA de 99,9 %?",
  "¿Cómo se calcula la pérdida en espacio libre?",
  "Redacta un ejemplo sobre cómo calcular el tiempo de descarga de un archivo de 1 GB a 10 Mbps.",
  "Resume el texto: Calcula la indisponibilidad mensual con 99,9 % de disponibilidad.",
  "Compara el precio de dos ofertas con 99,9 % y 99,5 % de disponibilidad mensual.",
  "Compara fibra y radioenlace para conectar dos sedes rurales y justifica la elección.",
  "¿Cuál es el precio de una transferencia bancaria de 100 dólares?",
]) {
  test("Preserva el propósito sin fingir un cálculo: " + q, () => {
    assert.ok(!["calculation","missing-input"].includes(run(q).answerKind));
  });
}

test("La estrategia fija y los umbrales conservan la naturaleza cuantitativa y el modo híbrido", () => {
  const q = "Calcula la demora de descarga de 1 GB a 10 Mbps.";
  const fixed = runDemo(q, "economy", {classifier:"hybrid"});
  assert.equal(fixed.queryType,"reasoning");
  assert.equal(fixed.tier,"economy");
  assert.equal(fixed.answerKind,"calculation");
  assert.ok(classify(q).reasons.some(reason => /cálculo técnico/.test(reason)));
});
