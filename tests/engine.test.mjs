import test from "node:test";
import assert from "node:assert/strict";
import {
  TIERS, classify, makeEstimate, runDemo, estimateTokens, validatePrompt,
} from "../core/engine.mjs";

const cases = [
  ["¿Qué es la latencia en una red?", "simple", "economy"],
  ["Define jitter.", "simple", "economy"],
  ["¿Qué significa DNS?", "simple", "economy"],
  ["What is a VLAN?", "simple", "economy"],
  ["¿Qué es la arquitectura de una red?", "simple", "economy"],
  ["Redacta un aviso de mantenimiento de la red para los usuarios.", "generation", "standard"],
  ["Prepara un correo de bienvenida para un cliente.", "generation", "standard"],
  ["Traduce el informe al inglés.", "generation", "standard"],
  ["Rewrite the following paragraph.", "generation", "standard"],
  ["Resume el texto: Compara el presupuesto, evalúa el riesgo y prioriza los cambios.", "generation", "standard"],
  ["Compara fibra y radioenlace para conectar dos sedes rurales y justifica la elección.", "reasoning", "premium"],
  ["Diagnostica las causas de la alta latencia al cambiar de proveedor.", "reasoning", "premium"],
  ["Diseña una red para cuatro sedes y una estrategia de recuperación.", "reasoning", "premium"],
  ["Calcula el presupuesto de enlace y el margen disponible.", "reasoning", "premium"],
  ["Compare ISP failover strategies.", "reasoning", "premium"],
];
for (const [prompt, queryType, tier] of cases) {
  test("Enruta: " + prompt, () => {
    const route = classify(prompt);
    assert.equal(route.queryType, queryType);
    assert.equal(route.tier, tier);
    assert.equal(route.model, TIERS[tier].name);
    assert.equal(route.strategy, "adaptive");
    assert.ok(route.reasons.length >= 2);
    assert.ok(route.score >= 0 && route.score <= 100);
  });
}

test("Los umbrales usan límites inclusivos y no cambian el tipo de consulta", () => {
  const prompt = "Traduce lo siguiente al portugués.";
  const { score } = classify(prompt);
  assert.equal(classify(prompt, "adaptive", {standardThreshold: score, premiumThreshold: score + 1}).tier, "standard");
  assert.equal(classify(prompt, "adaptive", {standardThreshold: 1, premiumThreshold: score}).tier, "premium");
  assert.equal(classify(prompt, "adaptive", {standardThreshold: score + 1, premiumThreshold: 100}).tier, "economy");
  assert.equal(classify(prompt, "adaptive", {standardThreshold: 1, premiumThreshold: score}).queryType, "generation");
});

test("Las rutas fijas conservan la clasificación y permiten comparar el mismo prompt", () => {
  const prompt = "¿Qué es DNS?";
  for (const tier of Object.keys(TIERS)) {
    const r = classify(prompt, tier);
    assert.equal(r.queryType, "simple");
    assert.equal(r.tier, tier);
    assert.equal(r.model, TIERS[tier].name);
  }
});

test("Valida tipos, cadenas vacías, longitud y umbrales", () => {
  for (const prompt of [undefined, 3, {}, "", "\n  ", "a".repeat(12001)]) assert.throws(() => classify(prompt), RangeError);
  assert.equal(validatePrompt("  abc   "), "abc");
  assert.ok(classify("a".repeat(12000)));
  assert.throws(() => classify("Prueba", "invalid"), RangeError);
  for (const options of [null, [], "20", {standardThreshold: 0}, {premiumThreshold: 101},
    {standardThreshold: false}, {standardThreshold: 4.2}, {standardThreshold: 50, premiumThreshold: 50}]) {
    assert.throws(() => classify("Prueba", "adaptive", options), RangeError);
  }
});

test("La ruta recomendada y la respuesta de muestra son independientes de la política fija", () => {
  const r = runDemo("Redacta un aviso de mantenimiento de la red.", "premium");
  assert.equal(r.mode, "demo");
  assert.equal(r.tokenSource, "estimated");
  assert.equal(r.answerKind, "template");
  assert.match(r.answer, /\[fecha\]/);
  assert.equal(r.tier, "premium");
  assert.equal(r.savingsUsd, 0);
  assert.ok(r.latencyMs >= 0);
});

test("Los ejemplos de análisis, los términos individuales y los extractos tienen salida comprobable", () => {
  const analysis = runDemo(cases[10][0]);
  assert.equal(analysis.answerKind, "reference");
  assert.match(analysis.answer, /Fresnel/);
  assert.equal(runDemo("Define jitter.").answerKind, "reference");
  const answer = runDemo("Resume el texto: La red troncal estará disponible mañana. El equipo de operaciones recibió el aviso. Se emitirá un nuevo reporte.");
  assert.equal(answer.answerKind, "extract");
  assert.equal(answer.answer, "La red troncal estará disponible mañana. El equipo de operaciones recibió el aviso.");
});

test("Un texto libre sin referencia conserva su ruta, sin fingir inferencia ni tokens de salida", () => {
  const r = runDemo("¿Cuál es la capital de Noruega?");
  assert.equal(r.answerKind, "routing-only");
  assert.match(r.answer, /no tiene una respuesta de muestra/);
  assert.equal(r.outputTokens, 0);
  assert.equal(r.inputTokens, estimateTokens("¿Cuál es la capital de Noruega?"));
});

test("La aritmética FinOps usa precios por millón de entrada y salida, con base premium equivalente", () => {
  const e = makeEstimate("economy", 1_000_000, 1_000_000);
  assert.equal(e.costUsd, .5);
  assert.equal(e.baselineUsd, 11.25);
  assert.equal(e.savingsUsd, 10.75);
  assert.ok(Math.abs(e.savingsPct - 100 * 10.75 / 11.25) < 1e-12);
  assert.equal(makeEstimate("standard", 12, 0).costUsd, .30 * 12 / 1e6);
  assert.equal(makeEstimate("premium", 20, 35).savingsUsd, 0);
  assert.deepEqual(makeEstimate("economy", 0, 0), {costUsd: 0, baselineUsd: 0, savingsUsd: 0, savingsPct: 0});
  for (const n of [undefined, -1, false, 1.5, NaN, Infinity]) assert.throws(() => makeEstimate("economy", n, 0), RangeError);
  assert.throws(() => makeEstimate("__proto__", 0, 0), RangeError);
});

test("El clasificador híbrido aporta evidencia vectorial reproducible a una petición indirecta", () => {
  const prompt = "Una carta para comunicar un cambio de horario al personal.";
  const initial = classify(prompt);
  assert.equal(initial.classifier, "rules");
  assert.deepEqual(initial, classify(prompt, "adaptive", {classifier: "heuristic"}));
  assert.deepEqual(initial, classify(prompt, "adaptive", {classifier: "rules"}));
  assert.equal(initial.queryType, "simple");
  const refined = classify(prompt, "adaptive", {classifier: "hybrid"});
  assert.equal(refined.classifier, "hybrid");
  assert.equal(refined.queryType, "generation");
  assert.equal(refined.tier, "standard");
  assert.equal(refined.vectorEvidence.applied, true);
  assert.equal(refined.vectorEvidence.candidate, "generation");
  assert.ok(refined.vectorEvidence.similarity >= .36 && refined.vectorEvidence.similarity <= 1);
  assert.deepEqual(refined, classify(prompt, "adaptive", {classifier:"hybrid"}));
  assert.match(refined.reasons.join(" "), /TF-IDF/);
});

test("El clasificador híbrido conserva las reglas cuando el vocabulario es desconocido", () => {
  const prompt = "qwxz xyzkl";
  const refined = classify(prompt, "adaptive", {classifier: "hybrid"});
  assert.equal(refined.vectorEvidence.applied, false);
  assert.equal(refined.tier, classify(prompt).tier);
  assert.equal(refined.score, classify(prompt).score);
  assert.throws(() => classify(prompt, "adaptive", {classifier:"otro"}), RangeError);
});

test("El híbrido evita clasificar una petición de resumen según las órdenes dentro del documento", () => {
  const r = classify("Resume el texto: Ante la falla intermitente hay dos hipótesis rivales. ¿Cuál explica mejor la evidencia?", "adaptive", {classifier: "hybrid"});
  assert.equal(r.queryType, "generation");
  assert.equal(r.tier, "standard");
});
