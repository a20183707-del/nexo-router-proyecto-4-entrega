import { architectureFigure } from './arquitectura.mjs';
import { renderCloudEvidence } from "./cloud-evidence.mjs";
import { CORPUS, runBenchmark, benchmarkCsv } from "../core/benchmark.mjs";

const strategyNames = {
  adaptive: "Adaptativa",
  economy: "Económica fija",
  standard: "Estándar fija",
  premium: "Premium fija"
};
const tierNames = { economy: "Económico", standard: "Estándar", premium: "Premium" };
const queryNames = { simple: "Simple", generation: "Generativa", reasoning: "Razonamiento" };
const fmt = (value, digits = 1) => Number.isFinite(value)
  ? value.toLocaleString("es-PE", { maximumFractionDigits: digits, minimumFractionDigits: digits })
  : "—";
const percent = (value) => Number.isFinite(value) ? fmt(value) + " %" : "—";
const usd = (value) => Number.isFinite(value) ? "US$ " + fmt(value, 5) : "—";
const ms = (value) => Number.isFinite(value) ? fmt(value, value < 1 ? 3 : 1) + " ms" : "—";
const fileBase = "/files/";
let latestReport;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function action(label, click, className = "ev-btn") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", click);
  return button;
}
function fileLink(label, path, className = "ev-link") {
  const link = el("a", className, label);
  link.href = fileBase + path;
  link.download = path.split("/").pop();
  return link;
}
function makeTable(headers, rows, caption, rowHeadings = true) {
  const wrap = el("div", "ev-table-wrap");
  const table = el("table", "ev-table");
  table.append(el("caption", "ev-sr", caption));
  const header = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = el("th", "", label);
    cell.scope = "col";
    header.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((item, index) => {
      const isHeading = rowHeadings && index === 0;
      const cell = el(isHeading ? "th" : "td");
      if (isHeading) cell.scope = "row";
      if (item instanceof Node) cell.append(item);
      else cell.textContent = item;
      tr.append(cell);
    });
  }
  wrap.append(table);
  return wrap;
}
function downloadText(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = el("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function section(title, intro) {
  const node = el("section", "ev-panel");
  const head = el("div", "ev-panel-head");
  head.append(el("h2", "", title));
  if (intro) head.append(el("p", "ev-muted", intro));
  node.append(head);
  return node;
}
function detail(title) {
  const item = el("details", "ev-details");
  item.append(el("summary", "", title));
  return item;
}
function scoreTile(name, value, note) {
  const item = el("div", "ev-kpi");
  item.append(el("span", "ev-kpi-label", name), el("strong", "", value), el("span", "ev-kpi-note", note));
  return item;
}
function results(report) {
  const out = el("div", "ev-stack");
  const adaptive = report.strategies.find((s) => s.strategy === "adaptive");
  const overview = section("Resultado de la estrategia adaptativa", "Comparación económica frente a enviar las mismas consultas al nivel premium.");
  const tiles = el("div", "ev-tiles");
  tiles.append(
    scoreTile("Acierto de routing", percent(adaptive.accuracyPct), adaptive.correct + " de " + adaptive.requests + " decisiones"),
    scoreTile("Ahorro estimado", percent(adaptive.savingsPct), "Sobre tokens equivalentes"),
    scoreTile("Costo por 1.000", usd(adaptive.costPer1kUsd), "Proyección en dólares")
  );
  overview.append(tiles);
  if (Number.isFinite(adaptive.sampleAnswerRequests) && Number.isFinite(adaptive.routingOnlyRequests)) {
    const mix = adaptive.sampleAnswerRequests + " solicitudes con respuesta de muestra y " + adaptive.routingOnlyRequests + " con solo clasificación. Estas últimas tienen cero tokens de salida en el cálculo. El costo refleja esta mezcla del ensayo.";
    overview.append(el("p", "ev-callout", mix));
  }
  const compares = section("Comparación de estrategias", "La latencia y el rendimiento miden la ejecución local de esta prueba.");
  compares.append(makeTable(
    ["Estrategia", "Acierto", "Ahorro est.", "US$ / 1.000", "Latencia media", "Consultas/s"],
    report.strategies.map((s) => [
      strategyNames[s.strategy], percent(s.accuracyPct), percent(s.savingsPct), fmt(s.costPer1kUsd, 5),
      ms(s.latencyMs), fmt(s.throughputRps, 0)
    ]), "Los cinco indicadores del proyecto por estrategia"
  ));
  const split = detail("Latencia por tipo, calidad y eficiencia");
  split.append(el("p", "ev-muted", "ROUGE-L F1 compara las respuestas de demostración con los textos de referencia. El puntaje de eficiencia combina acierto y ahorro según la fórmula indicada en la metodología."));
  split.append(makeTable(
    ["Estrategia", "Simple", "Generativa", "Razonamiento", "ROUGE-L F1", "Eficiencia"],
    report.strategies.map((s) => [
      strategyNames[s.strategy], ...Object.keys(queryNames).map((type) => ms(s.byType[type]?.latencyMs)),
      percent(s.rougeLF1Pct), fmt(s.efficiencyScore, 1)
    ]), "Latencia media por tipo de consulta y medidas complementarias"
  ));
  compares.append(split);
  if (report.sensitivity?.length) {
    const sensitivity = detail("Sensibilidad del costo a la longitud de respuesta");
    const text = report.method.sensitivity || "Proyección con un número fijo de tokens de salida por solicitud.";
    sensitivity.append(el("p", "ev-muted", text));
    const sample = report.sensitivity[0].strategies;
    sensitivity.append(makeTable(
      ["Estrategia", ...report.sensitivity.map(s => s.outputTokensPerRequest + " tokens · US$/1.000")],
      sample.map(s => [strategyNames[s.strategy], ...report.sensitivity.map(scenario =>
        fmt(scenario.strategies.find(x => x.strategy === s.strategy)?.costPer1kUsd, 5))]),
      "Costos proyectados usando la misma longitud de respuesta para las cuatro estrategias"
    ));
    compares.append(sensitivity);
  }
  const method = detail("Metodología y límites de la prueba");
  const methodLabels = { accuracy: "Acierto", savings: "Ahorro", costPer1k: "Costo por 1.000 consultas", latency: "Latencia", throughput: "Rendimiento", efficiency: "Eficiencia", labels: "Etiquetado", quality: "Calidad" };
  const dl = el("dl", "ev-dl");
  for (const [id, term] of Object.entries(methodLabels)) {
    if (!report.method?.[id]) continue;
    dl.append(el("dt", "", term), el("dd", "", report.method[id]));
  }
  method.append(dl);
  const cases = detail("Ver consultas y decisiones de la estrategia adaptativa");
  cases.append(makeTable(
    ["Consulta", "Nivel esperado", "Nivel elegido", "Evaluación"],
    adaptive.results.map((r) => [r.prompt, tierNames[r.expectedTier], tierNames[r.selectedTier], r.correct ? "Acierto" : "Diferencia"]),
    "Detalle por consulta del corpus académico", false
  ));
  const exportRow = el("div", "ev-actions");
  exportRow.append(
    action("Descargar detalle CSV", () => downloadText("\uFEFF" + benchmarkCsv(report), "nexo-comparacion-routing.csv", "text/csv;charset=utf-8")),
    action("Descargar informe JSON", () => downloadText(JSON.stringify(report, null, 2), "nexo-informe-experimento.json", "application/json"))
  );
  compares.append(cases, method, exportRow);
  out.append(overview, compares);
  return out;
}

function ollamaComparison() {
  const path = "docs/evidencia/inferencia-ollama-real.json";
  const card = section("Comparación real con Ollama", "Las mismas consultas se ejecutaron una vez por estrategia. Los tiempos corresponden al recorrido HTTP completo.");
  const table = el("div");
  table.setAttribute("aria-live", "polite");
  table.append(el("p", "ev-muted", "Cargando mediciones…"));
  const link = fileLink("Descargar evidencia de las ejecuciones (JSON)", path);
  card.append(table, link);
  fetch(fileBase + path).then(async response => {
    if (!response.ok) throw Error();
    const { pairedPremiumComparison: run } = await response.json();
    const strategies = [["adaptive", "Adaptativa"], ["premium", "Premium fija"]];
    const rows = strategies.map(([key,name]) => {
      const m = run.totals[key];
      if (!m || m.requests !== run.caseCount || !Number.isInteger(m.requests) ||
          ![m.inputTokens,m.outputTokens,m.sumClientElapsedMs].every(n => Number.isFinite(n) && n >= 0)) throw Error();
      return [name, String(m.requests), String(m.inputTokens), String(m.outputTokens), fmt(m.sumClientElapsedMs / 1000,3) + " s",
        Number.isFinite(m.measuredCostUsd) ? usd(m.measuredCostUsd) : "Sin medición"];
    });
    table.replaceChildren(makeTable(["Estrategia","Consultas","Tokens de entrada","Tokens de salida","Tiempo HTTP total","Costo"], rows, "Resultados medidos de las dos estrategias en la API de Ollama"),
      el("p","ev-callout","En las dos últimas consultas premium, el modelo ya estaba cargado. Con tres casos, la diferencia de tiempo también puede depender de la longitud de las respuestas."));
  }).catch(() => table.replaceChildren(el("p","ev-muted","No se pudo leer la medición. La evidencia original está disponible para descargar.")));
  return card;
}
function parallelComparison() {
  const path="docs/evidencia/experimento-paralelo-v3.json";
  const card=section("Ejecución paralela con modelos locales","Medición de las políticas adaptativa y premium sobre el mismo conjunto de consultas.");
  const body=el("div");body.setAttribute("aria-live","polite");body.append(el("p","ev-muted","Cargando la medición registrada…"));
  card.append(body,fileLink("Descargar evidencia del experimento paralelo (JSON)",path));
  fetch(fileBase+path).then(async response=>{
    if(!response.ok)throw Error();
    const data=await response.json();
    if(!Array.isArray(data.policies)||data.policies.length!==2)throw Error();
    const rows=data.policies.map(p=>[
      strategyNames[p.strategy]||p.strategy, String(p.requests), String(p.successes), String(p.errors),
      Number.isFinite(p.wallMs)?fmt(p.wallMs/1000,3)+" s":"—", fmt(p.throughputRps,2),
      percent(p.accuracyPct),percent(p.meanRougeLF1Pct),usd(p.scenarioCostPer1kUsd)
    ]);
    const overlap=data.overlap;
    const notes=[];
    if(Number.isInteger(overlap?.maxConcurrentHttp))notes.push("Máximo de solicitudes HTTP simultáneas: "+overlap.maxConcurrentHttp+".");
    if(Number.isInteger(overlap?.maxResidentModels))notes.push("Máximo de modelos residentes: "+overlap.maxResidentModels+".");
    if(typeof overlap?.crossModelInterleaving==="boolean")notes.push(overlap.crossModelInterleaving?"Se observaron solicitudes a modelos diferentes con intervalos solapados.":"No se observó solapamiento de solicitudes a modelos diferentes.");
    if(Number.isFinite(data.comparison?.scenarioSavingsPct))notes.push("Ahorro del escenario tarifario: "+percent(data.comparison.scenarioSavingsPct)+".");
    notes.push("El escenario aplica tarifas de referencia de Vertex AI a los tokens de Ollama. Los tokenizadores pueden diferir. El costo monetario local quedó sin medir. ROUGE-L compara el texto con la referencia.");
    body.replaceChildren(makeTable(["Política","Solicitudes","Éxitos","Errores","Tiempo total","Consultas/s","Acierto del nivel","ROUGE-L F1","US$/1.000 · escenario"],rows,"Experimento paralelo sobre modelos locales"),el("p","ev-callout",notes.join(" ")));
  }).catch(()=>body.replaceChildren(el("p","ev-muted","La medición no está disponible en este momento.")));
  return card;
}

function classifierComparison() {
  const path="docs/evidencia/evaluacion-ciega-v3.json";
  const card=section("Evaluación ciega del clasificador · V3","Las etiquetas se fijaron antes de ejecutar los tres métodos. El acierto mide la elección del nivel.");
  const body=el("div");body.setAttribute("aria-live","polite");body.append(el("p","ev-muted","Cargando resultados…"));
  card.append(body,fileLink("Descargar casos, predicciones y errores (JSON)",path));
  fetch(fileBase+path).then(async response=>{
    if(!response.ok)throw Error();
    const data=await response.json();
    if(!Number.isInteger(data.count)||!Array.isArray(data.classifiers)||!data.classifiers.length)throw Error();
    const names={rules:"Reglas",hybrid:"Híbrido · TF-IDF",semantic:"Embeddings semánticos"};
    body.replaceChildren(makeTable(["Método","Aciertos","Exactitud","Macro-F1"],data.classifiers.map(c=>[
      names[c.classifier]||c.classifier,c.correct+" / "+data.count,percent(c.accuracyPct),percent(c.macroF1Pct)
    ]),"Comparación de clasificación en un conjunto fijado antes de la medición"),el("p","ev-muted","Las etiquetas se elaboraron con asistencia de IA y quedan pendientes de revisión humana."));
  }).catch(()=>body.replaceChildren(el("p","ev-muted","La medición no está disponible en este momento.")));
  return card;
}

const premiumV4Path = "docs/evidencia/finops-premium-v4.json";
const blindV4Path = "docs/evidencia/evaluacion-ciega-v4.json";
const policyV4Path = "docs/evidencia/experimento-politicas-v4.json";
const policyNames = {semantic:"Embeddings semánticos · V3",balanced:"Semántico calibrado · V4"};

function renderPremiumBaseline(data,body) {
  const [adaptive,premium]=["adaptive","premium"].map(strategy=>data.policies?.find(p=>p.strategy===strategy));
  if(!Number.isInteger(data.caseCount)||!adaptive||!premium)throw Error();
  const rows=[adaptive,premium].map(p=>[strategyNames[p.strategy],p.successes+" / "+p.requests,
    percent(p.accuracyPct),p.checks.passed+" / "+p.checks.total,percent(p.rougeLF1Pct),
    ms(p.meanLatencyMs),fmt(p.throughputRps,2),usd(p.scenarioCostPer1kUsd)]);
  const savings=data.comparison?.scenarioSavingsPct;
  const cost=Number.isFinite(savings)?(savings===0?"Las estrategias tuvieron el mismo costo modelado.":"Frente a premium fijo, la estrategia adaptativa "+(savings>0?"redujo":"aumentó")+" el costo modelado un "+fmt(Math.abs(savings),2)+" %."):"El ahorro modelado no está disponible.";
  body.replaceChildren(el("p","ev-callout",cost+" Cada estrategia procesó las mismas "+data.caseCount+" consultas con Ollama. El costo aplica tarifas de referencia a tokens medidos. El ensayo no midió facturación ni consumo eléctrico."),
    makeTable(["Estrategia","Respuestas","Acierto de ruta","Controles de contenido","ROUGE-L F1","Latencia media","Consultas/s","US$/1.000 · modelo tarifario"],rows,"Router calibrado V4 frente al modelo premium fijo con inferencia Ollama"));
  const detailNode=detail("Latencia por tipo e índice de eficiencia");
  detailNode.append(makeTable(["Estrategia","Simple · media","Generativa · media","Razonamiento · media","Eficiencia (0–100)"],[adaptive,premium].map(p=>[strategyNames[p.strategy],...["simple","generation","reasoning"].map(key=>ms(p.byType?.[key]?.meanLatencyMs)),fmt(p.efficiencyScore,2)]),"Latencia de las ejecuciones e índice de eficiencia por estrategia"),
    el("p","ev-muted","El índice combina exactitud de ruta y ahorro positivo con una media armónica. Un ahorro nulo o negativo da cero. La calidad del texto se evalúa por separado."));
  const example=data.cases?.find(c=>c.runs?.adaptive?.ok&&c.runs?.premium?.ok&&c.runs.adaptive.modelId!==c.runs.premium.modelId);
  if(example){
    const outputs=detail("Leer un par de respuestas reales de Ollama");
    outputs.append(el("strong","",example.prompt),el("p","ev-muted","Referencia del ensayo: "+example.reference));
    for(const [key,label] of [["adaptive","Adaptativa"],["premium","Premium fija"]]){
      const run=example.runs[key];outputs.append(el("h3","",label+" · "+run.modelId),el("p","answer-text",run.answer));
    }
    body.append(outputs);
  }
  body.append(detailNode,el("p","ev-muted","Los controles verifican requisitos concretos del texto generado. ROUGE-L mide coincidencia con una referencia. Esta muestra de consultas conocidas permite examinar los intercambios entre costo, latencia y calidad."));
}
function renderBlindV4(data,body) {
  if (!Number.isInteger(data.count) || !data.classifiers?.length || !Array.isArray(data.cases)) throw Error();
  const ratio = metric => Number.isInteger(metric?.n) && Number.isInteger(metric.denominator)
    ? metric.n+" / "+metric.denominator+" · "+percent(metric.pct) : "—";
  const rows=data.classifiers.map(c=>[policyNames[c.classifier]||c.classifier,c.correct+" / "+data.count,
    percent(c.macroF1Pct),ratio(c.asymmetric?.premiumToEconomy),ratio(c.asymmetric?.economyToPremium)]);
  body.replaceChildren(makeTable(["Clasificador","Aciertos","Macro-F1","Premium → económico","Económico → premium"],rows,"Aciertos y errores extremos por nivel esperado"),
    el("p","ev-muted","Premium → económico cuenta las consultas que requerían premium y recibieron el nivel económico. Económico → premium mide el error inverso. Cada tasa usa solo los casos de su nivel esperado."));
  const changes=data.changes||data.cases.filter(c=>c.predictions.semantic!==c.predictions.balanced);
  const improved=changes.find(c=>c.predictions.balanced===c.expectedTier);
  const worsened=changes.find(c=>c.predictions.semantic===c.expectedTier);
  const missed=data.cases.find(c=>c.predictions.balanced!==c.expectedTier&&c.id!==worsened?.id);
  const examples=[];
  for(const candidate of [improved,worsened,missed,...changes,...data.cases]){
    if(candidate&&!examples.some(c=>c.id===candidate.id))examples.push(candidate);
    if(examples.length===3)break;
  }
  if(examples.length){
    body.append(el("h3","","Decisiones por consulta"),makeTable(["Consulta","Nivel esperado","Semántico V3","Calibrado V4"],examples.map(c=>[
      c.prompt,tierNames[c.expectedTier],tierNames[c.predictions.semantic],tierNames[c.predictions.balanced]
    ]),"Ejemplos del banco reservado, incluidos desaciertos si los hubo"));
  }
  const balance=data.changeCounts;
  const summary=balance? " El calibrado corrigió "+balance.corrected+" decisiones y perdió "+balance.regressed+" aciertos anteriores.":"";
  body.append(el("p","ev-callout",changes.length+" de "+data.count+" consultas cambiaron de nivel."+summary+" "+(data.authorship||"Las etiquetas se fijaron antes de medir.")));
}

function renderInferenceV4(data,body) {
  if(!Number.isInteger(data.caseCount)||!data.policies?.length)throw Error();
  const rows=data.policies.map(p=>[policyNames[p.classifier]||p.classifier,p.successes+" / "+p.requests,p.premiumSelections,
    p.checks.passed+" / "+p.checks.total,percent(p.rougeLF1Pct),ms(p.meanLatencyMs),usd(p.scenarioCostPer1kUsd)]);
  const savings=data.comparison?.scenarioSavingsPct;
  const cost=Number.isFinite(savings)?(savings===0?" El costo estimado fue igual para las dos políticas.":" El costo estimado del calibrado "+(savings<0?"subió ":"bajó ")+fmt(Math.abs(savings),2)+" %"+" frente al semántico V3."):"";
  body.replaceChildren(makeTable(["Clasificador","Respuestas","Elecciones premium","Comprobaciones superadas","ROUGE-L F1","Latencia media","US$/1.000 · escenario"],rows,"Inferencia real por clasificador sobre las mismas consultas"),
    el("p","ev-callout",data.caseCount+" consultas por política. Las comprobaciones se aplican a las respuestas de los modelos y ROUGE-L mide coincidencia textual con la referencia."+cost+" Los importes aplican tarifas de referencia a tokens observados. El costo monetario de la inferencia local quedó sin medir."));
}

function policyStudy(title,intro,path,draw) {
  const card=section(title,intro);
  const body=el("div","ev-study");body.setAttribute("aria-live","polite");body.append(el("p","ev-muted","Cargando mediciones…"));
  card.append(body,fileLink("Descargar mediciones y casos (JSON)",path));
  fetch(fileBase+path).then(async response=>{
    if(!response.ok)throw Error();
    draw(await response.json(),body);
  }).catch(()=>body.replaceChildren(el("p","ev-muted","La medición no está disponible en este momento.")));
  return card;
}

export function renderExperiments(container) {
  const root = el("div", "ev ev-stack");
  container.replaceChildren(root);
  const form = section("Comparar estrategias", "Un mismo corpus etiquetado permite contrastar el router adaptativo con tres niveles fijos.");
  const setup = el("div", "ev-setup");
  const summary = el("p", "ev-setup-summary");
  summary.append(el("strong", "", String(CORPUS.length)), document.createTextNode(" consultas por estrategia"));
  const controls = el("div", "ev-controls");
  const label = el("label", "ev-input-label", "Repeticiones");
  const repeat = el("select", "ev-select");
  for (const n of [1, 3, 5]) {
    const option = el("option", "", String(n));
    option.value = String(n);
    repeat.append(option);
  }
  if (latestReport) repeat.value = String(latestReport.repetitions);
  label.append(repeat);
  const run = action("Ejecutar experimento", async () => {
    run.disabled = true;
    repeat.disabled = true;
    message.textContent = "Evaluando las cuatro estrategias…";
    await new Promise((resolve) => setTimeout(resolve, 25));
    try {
      const report = runBenchmark({ repetitions: Number(repeat.value) });
      latestReport = report;
      target.replaceChildren(results(report));
      message.textContent = "Prueba completada · " + report.caseCount + " consultas × " + report.strategies.length + " estrategias × " + report.repetitions + " rep.";
    } catch {
      message.textContent = "La prueba se interrumpió. Puedes volver a ejecutarla.";
    } finally {
      run.disabled = false;
      repeat.disabled = false;
    }
  }, "ev-btn ev-primary");
  controls.append(label, run);
  setup.append(summary, controls);
  const message = el("p", "ev-callout", "La prueba se ejecuta en este navegador con respuestas de demostración y tarifas de referencia. La inferencia externa y la facturación quedan fuera de la medición.");
  message.setAttribute("role", "status");
  form.append(setup, message);
  const target = el("div");
  if (latestReport) target.append(results(latestReport));
  else {
    const snapshot = section("Informe de referencia", "La corrida guardada incluye el costo de entrada de todas las consultas y el de salida cuando hay respuesta de muestra. El informe FinOps identifica ambas poblaciones.");
    const links = el("div", "ev-actions");
    links.append(
      action("Leer informe FinOps", (event) => openFile("Informe FinOps", "docs/informe-finops.md", event.currentTarget)),
      fileLink("Descargar corrida V2 · 24 nov 2026", "docs/evidencia/benchmark-v2.json", "ev-btn")
    );
    snapshot.append(links);
    target.append(snapshot);
  }
  root.append(
    policyStudy("FinOps V4 · router adaptativo frente a premium fijo","Generaciones reales sobre los mismos casos, con el clasificador calibrado y la caché desactivada.",premiumV4Path,renderPremiumBaseline),
    policyStudy("¿Qué errores cambia el clasificador calibrado?","Dos políticas eligen modelo para las mismas consultas reservadas. Compara el riesgo de asignar un nivel insuficiente con el de pagar por un nivel innecesario.",blindV4Path,renderBlindV4),
    policyStudy("Calidad y costo al generar respuestas","Ensayo pareado con modelos Ollama, la misma configuración y caché desactivada.",policyV4Path,renderInferenceV4),
    parallelComparison(), classifierComparison(), ollamaComparison(), form, target);
}

const editableFiles = [
  ["Informe del proyecto", "docs/informe-proyecto.docx"],
  ["Informe FinOps", "docs/informe-finops.docx"],
  ["Guía de usuario", "docs/guia-usuario.docx"],
  ["Guía de administrador", "docs/guia-administrador.docx"]
];
const docs = [
  ["Guía de usuario", "Cómo enviar consultas, interpretar la decisión y ejecutar un experimento.", "docs/guia-usuario.md"],
  ["Guía de administrador", "Instalación, identidad, variables, operación y pruebas del servicio.", "docs/guia-administrador.md"],
  ["Diseño de arquitectura", "Flujo del router, selección de modelos y diagrama Mermaid.", "docs/arquitectura.md"],
  ["Ensayo FinOps V4 frente a premium fijo", "Comparación de gasto modelado, calidad, latencia e índice de eficiencia.", "docs/finops-premium-v4.md"],
  ["Resultados de FinOps V4", "Pares de respuestas Ollama y costos calculados a partir de sus tokens.", premiumV4Path],
  ["Informe FinOps", "Ahorro, costo por 1.000 consultas, eficiencia y condiciones del ensayo.", "docs/informe-finops.md"],
  ["Matriz de entregables V4", "Los 12 componentes de evaluación, su estado y la evidencia asociada.", "docs/matriz-entregables.md"],
  ["Validación aritmética V4", "Cálculo exacto, comparación con el modelo y condiciones para guardar la respuesta en caché.", "docs/validacion-aritmetica-v4.md"],
  ["Evidencia de caché y cálculo V4", "Solicitud matemática, ejecuciones con Ollama y llamadas efectivas al proveedor.", "docs/evidencia/cache-v4.json"],
  ["Política semántica calibrada", "Ajuste del clasificador y penalizaciones asignadas a cada par de niveles.", "core/balanced/protocolo.md"],
  ["Evaluación ciega V4", "Método, errores asimétricos y alcance de la comparación con el clasificador semántico V3.", "docs/evaluacion-ciega-v4.md"],
  ["Clasificadores V3 y V4 en el banco reservado", "Niveles esperados, decisiones y errores extremos por clasificador.", blindV4Path],
  ["Método del ensayo de inferencia V4", "Consultas pareadas, modelos y controles de calidad aplicados al texto generado por Ollama.", "docs/experimento-politicas-v4.md"],
  ["Comparación pareada de inferencia V4", "Resultados de calidad, uso de premium y costo hipotético en los mismos casos con Ollama.", policyV4Path],
  ["Visor de evidencia de GCP", "Cómo interpretar registros locales de aceptación y escalado.", "docs/visor-gcp-v4.md"],
  ["Ensayo en GCP", "Alcance del ensayo y del acceso disponible a los servicios de la nube.", "docs/ensayo-gcp-v4.md"],
  ["Soporte con fuentes verificadas", "Alcance del glosario documentado y la generación de avisos con datos facilitados.", "docs/soporte-verificado.md"],
  ["Observabilidad V3", "Indicadores por modelo, errores, costos, etiquetas de referencia y exportación de eventos.", "docs/observabilidad.md"],
  ["Embeddings semánticos V3", "Modelo, licencia y método de preparación de los vectores locales.", "core/semantic/NOTICE.md"],
  ["Método y resultados de la evaluación ciega V3", "Composición del banco, definición de métricas y límites de la evaluación.", "docs/evaluacion-ciega-v3.md"],
  ["Evaluación ciega de los tres clasificadores V3", "Etiquetas fijadas antes de medir; incluye aciertos, macro-F1 por método y decisiones por consulta.", "docs/evidencia/evaluacion-ciega-v3.json"],
  ["Evaluación semántica sobre el banco de V2", "Comparación en 48 casos conocidos y detalle de los errores.", "core/semantic/evaluacion-v3.json"],
  ["Experimento de inferencia paralela V3", "Solicitudes concurrentes por política, salidas de modelos y calidad según las referencias del ensayo.", "docs/evidencia/experimento-paralelo-v3.json"],
  ["Contenedor OCI V3", "Construcción y comprobaciones de la imagen del servicio.", "docs/contenedor-v3.md"],
  ["Evidencia de contenedor OCI V3", "Registro reproducible de la verificación de la imagen.", "docs/evidencia/contenedor-oci-v3.json"],
  ["Evaluación independiente V1 y V2", "Exactitud, macro-F1 y errores con 48 consultas reservadas.", "docs/evaluacion-v2.md"],
  ["Comparación de clasificadores · 24 nov 2026", "Resultados individuales, etiquetas y matrices de ambas versiones.", "docs/evidencia/comparacion-v2.json"],
  ["Benchmark V2 · 24 nov 2026", "Corrida V2 de las cuatro estrategias en el corpus de 24 casos.", "docs/evidencia/benchmark-v2.json"],
  ["Benchmark V1 · 24 nov 2026", "Corrida histórica conservada para reproducir la comparación.", "docs/resultados-experimentales.json"],
  ["Guion de defensa", "Secuencia de demostración y preguntas para la sustentación.", "docs/guion-defensa.md"],
  ["Despliegue del laboratorio", "Instalación, despliegue del servicio y comprobaciones del entorno.", "docs/despliegue-laboratorio.md"],
  ["Evidencia de inferencia CPU", "Resultado registrado de generación con el modelo y runtime CPU.", "docs/evidencia/inferencia-cpu-real.json"],
  ["Escalado y arranque en Cloud Run", "Medición de latencia y réplicas con Cloud Monitoring.", "docs/prueba-escalado.md"],
  ["Aceptación en nube", "Procedimiento para aportar evidencia de inferencia, trazas y autoescalado en GCP.", "docs/aceptacion-nube.md"],
  ["Inferencia real con Ollama · tres niveles", "Consultas ejecutadas por la API del router en los niveles económico, estándar y premium, con modelos, tokens y tiempos registrados.", "docs/evidencia/inferencia-ollama-real.json"],
  ["Modelos locales con Ollama", "Configuración del servidor local, modelos y verificación de disponibilidad.", "docs/ollama.md"],
  ["Inferencia en dispositivo con GPU", "Selección y carga de modelos WebGPU en el navegador.", "docs/inferencia-navegador.md"],
  ["Inferencia en dispositivo con CPU", "Carga local de modelos y límites del motor CPU.", "docs/inferencia-cpu.md"]
];
const evidenceRows = [
  ["01","Caso de uso y KPIs","Definir consultas, reglas, límites y cinco KPIs: exactitud, ahorro, latencia por tipo, throughput y costo por mil.","Medido en laboratorio","Soporte de telecomunicaciones. El banco ciego y los ensayos Ollama aportan decisiones y tiempos. El costo es modelado.","docs/informe-proyecto.md"],
  ["02","Modelos e infraestructura","Justificar al menos tres modelos y una nube por tarifas, latencia, capacidades y limitaciones.","Parcial · falta Vertex","Tres modelos Ollama ejecutados y catálogo Gemini documentado. Falta medir los endpoints Vertex en GCP.","docs/informe-proyecto.md"],
  ["03","Patrón Model Router","Explicar con un diagrama cómo se clasifican las consultas, se puntúa la complejidad y se elige un nivel.","Implementado","El clasificador calibrado expone puntuación, penalizaciones y razones. Los umbrales y la estrategia fija son ajustables.","core/engine.mjs"],
  ["04","Contenerización","Empaquetar router, clasificador y registros en una imagen ligera multietapa, sin privilegios, con secretos externos y escaneo.","Verificado en OCI","El expediente 4.1 identifica construcción, pruebas HTTP y escaneo Trivy de la imagen.","Dockerfile"],
  ["05","Orquestación serverless","Configurar escalado por concurrencia, instancias calientes y mitigación del arranque en frío.","Pendiente en GCP","Se incluyen scripts de Cloud Run. Faltan réplicas observadas y mediciones de arranque en frío y en caliente.","infra/deploy-cloud-run.sh"],
  ["06","Arquitectura","Diagramar API, clasificador, selector, tres niveles de modelo y métricas. La extensión multinube es opcional.","Documentado","El diagrama Mermaid identifica las rutas del sitio y la arquitectura propuesta con Cloud Run y Vertex AI.","docs/arquitectura.md"],
  ["07","Pipeline de routing","Recorrer entrada, clasificación, selección, ejecución y respuesta. Comparar estrategias en costo, latencia y calidad.","Probado con Ollama","Los ensayos conservan consultas, niveles, respuestas, tokens, tiempos y controles de calidad; incluyen ROUGE-L.","docs/finops-premium-v4.md"],
  ["08","Serving gestionado","Optimizar endpoints y probar embeddings, modelos distintos en paralelo, concurrencia y timeouts.","Parcial · falta Vertex","Se probaron embeddings en CPU y modelos concurrentes con Ollama. Falta verificar paralelismo y timeouts en Vertex.","server/api.mjs"],
  ["09","CI/CD","Construir la imagen, configurar secretos, desplegar automáticamente, probar payloads reales y generar reportes.","Parcial · falta despliegue","GitHub Actions define el flujo. Faltan la corrida de CI y la revisión Cloud Run con su imagen y trazas de aceptación.",".github/workflows/cloud-run.yml"],
  ["10","FinOps","Comparar costo por petición y por mil, ahorro e índice de eficiencia. Evaluar umbrales, profundidad, cambio de modelo, caché y topes.","Medido con costos modelados","El informe usa tokens reales de Ollama y compara la estrategia adaptativa con premium fijo. Falta cotejo de facturación en GCP.","docs/informe-finops.md"],
  ["11","Observabilidad","Registrar acierto, solicitudes, latencia y costo por modelo, errores y logs en la nube seleccionada.","Parcial · falta Cloud Logging","El panel presenta la sesión y el visor cruza registros por ID. Faltan trazas de una ejecución autenticada en GCP.","docs/observabilidad.md"],
  ["12","Documentación final","Entregar guías de usuario y administrador con caso, diseño, modelos, costos, experimentos, pruebas, diagrama y lecciones.","Disponible","Cuatro documentos Word editables, matriz de cobertura, código y resultados reproducibles en el ZIP.","docs/matriz-entregables.md"]
];

function inlineText(node, source, baseFile) {
  const fragments = source.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  for (const frag of fragments) {
    if (frag.startsWith("**") && frag.endsWith("**")) node.append(el("strong", "", frag.slice(2, -2)));
    else if (frag.startsWith("`") && frag.endsWith("`")) node.append(el("code", "", frag.slice(1, -1)));
    else if (frag.startsWith("[") && frag.includes("](")) {
      const split = frag.indexOf("](");
      const label = frag.slice(1, split);
      const link = el("a", "ev-doc-link", label);
      try {
        const url = new URL(frag.slice(split + 2, -1), new URL(fileBase + baseFile, location.href));
        if (url.protocol !== "https:" && url.origin !== location.origin) throw Error();
        if (url.origin === location.origin && !url.pathname.startsWith(fileBase)) throw Error();
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        node.append(link);
      } catch { node.append(document.createTextNode(label)); }
    }
    else node.append(document.createTextNode(frag));
  }
}
function markdownView(source, path) {
  const body = el("article", "ev-doc");
  const lines = source.replaceAll("\r", "").split("\n");
  const flushText = (tag, value) => {
    const part = el(tag);
    inlineText(part, value, path);
    body.append(part);
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i++];
    if (!line.trim()) continue;
    if (/^\s*```/.test(line)) {
      const code = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i++;
      const graphic = /^\s*```mermaid\s*$/.test(line) ? architectureFigure(code) : null;
      body.append(graphic || el("pre", "", code.join("\n")));
    } else if (/^#{1,6}\s/.test(line)) {
      const hashes = line.match(/^#+/)[0].length;
      flushText("h" + Math.min(hashes + 1, 6), line.replace(/^#+\s*/, ""));
    } else if (line.trim().startsWith("|") && i < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i])) {
      const cells = (s) => s.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim());
      const header = cells(line);
      i++;
      const entries = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        entries.push(cells(lines[i++]).map((value) => {
          const cell = el("span");
          inlineText(cell, value, path);
          return cell;
        }));
      }
      body.append(makeTable(header, entries, "Tabla del documento", false));
    } else if (/^\s*(?:[-*]|\d+[.)])\s/.test(line)) {
      const list = el(/^\s*\d/.test(line) ? "ol" : "ul");
      const add = (l) => { const item = el("li"); inlineText(item, l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, ""), path); list.append(item); };
      add(line);
      while (i < lines.length && /^\s*(?:[-*]|\d+[.)])\s/.test(lines[i])) add(lines[i++]);
      body.append(list);
    } else if (!/^\s*[-*_]{3,}\s*$/.test(line)) flushText("p", line);
  }
  return body;
}

async function openFile(title, path, opener) {
  const dialog = el("dialog", "ev-modal ev");
  const header = el("div", "ev-modal-head");
  const h = el("h2", "", title);
  h.id = "ev-document-title";
  dialog.setAttribute("aria-labelledby", h.id);
  header.append(h, action("Cerrar", () => dialog.close()));
  const body = el("div", "ev-modal-body");
  const status = el("p", "ev-muted", "Abriendo documento…");
  status.setAttribute("role", "status");
  body.append(status);
  const foot = el("div", "ev-modal-footer");
  foot.append(fileLink("Descargar archivo", path, "ev-btn ev-primary"));
  dialog.append(header, body, foot);
  document.body.append(dialog);
  const cancel = new AbortController();
  dialog.addEventListener("close", () => { cancel.abort(); dialog.remove(); if (opener?.isConnected) opener.focus(); }, { once: true });
  dialog.showModal();
  try {
    const response = await fetch(fileBase + path, { signal: cancel.signal });
    if (!response.ok) throw Error();
    const data = await response.text();
    body.replaceChildren(path.endsWith(".md") ? markdownView(data, path) : el("pre", "ev-source", data));
    body.scrollTop = 0;
  } catch {
    if (!cancel.signal.aborted) status.textContent = "No se pudo abrir la vista en línea. Puedes descargar el archivo.";
  }
}

export function renderDeliverables(container) {
  const root = el("div", "ev ev-stack");
  container.replaceChildren(root);
  const bundle = el("div", "ev-bundle");
  const intro = el("div");
  intro.append(el("h2", "", "Paquete del proyecto"), el("p", "", "Código fuente, pruebas, documentación y configuración de despliegue de la versión 4."));
  const archives=el("div","ev-actions");
  archives.append(fileLink("Descargar proyecto V4.1 (.zip)", "nexo-router-v4.1.zip", "ev-btn ev-primary"),fileLink("Archivo histórico V4 (.zip)", "nexo-router-v4.zip", "ev-link"),fileLink("Archivo histórico V3 (.zip)", "nexo-router-v3.zip", "ev-link"));
  bundle.append(intro,archives);
  const audit = section("Auditoría de la primera versión", "Consulta los hallazgos por componente y la evidencia que motivó los cambios de V2.");
  const auditActions = el("div", "ev-actions");
  auditActions.append(action("Leer auditoría", (e) => openFile("Auditoría de la primera versión", "docs/auditoria-v1.md", e.currentTarget)), fileLink("Descargar auditoría en Word", "docs/auditoria-v1.docx", "ev-btn"));
  audit.append(auditActions);
  const editables = section("Entregables en Word", "Descarga los informes y las guías como archivos editables independientes.");
  const editableList = el("div", "ev-word-list");
  for (const [title, path] of editableFiles) {
    const link = fileLink(title + " (.docx)", path, "ev-btn");
    link.setAttribute("aria-label", "Descargar " + title + " en Word");
    editableList.append(link);
  }
  editables.append(editableList);
  const resources = section("Documentos y resultados");
  const list = el("div", "ev-resource-list");
  docs.forEach(([title, description, path]) => {
    const row = el("div", "ev-resource");
    const info = el("div");
    info.append(el("h3", "", title), el("p", "", description));
    const controls = el("div", "ev-file-actions");
    const view = action("Ver", (event) => openFile(title, path, event.currentTarget), "ev-link-button");
    view.setAttribute("aria-label", "Ver " + title);
    const download = fileLink("Descargar", path);
    download.setAttribute("aria-label", "Descargar " + title);
    controls.append(view, download);
    row.append(info, controls);
    list.append(row);
  });
  resources.append(list);
  const coverage = section("Los 12 pasos del Proyecto 4", "Cada fila relaciona el requisito del curso con la evidencia disponible y la comprobación pendiente.");
  const extraFiles = {
    "04": [["Expediente 4.1","docs/contenedor-v4.1.md"],["Verificación OCI 4.1","docs/evidencia/contenedor-oci-v4.1.json"], ["Escaneo 4.1","docs/evidencia/trivy-candidato-v4.1.json"]],
    "07": [["Adaptativa frente a premium",premiumV4Path],["Clasificación V4",blindV4Path], ["Inferencia V4",policyV4Path], ["Ensayo paralelo V3","docs/evidencia/experimento-paralelo-v3.json"]],
    "08": [["Evidencia de Ollama", "docs/evidencia/inferencia-ollama-real.json"], ["Ensayo de embeddings", "docs/embeddings.md"], ["Evaluador de Vertex", "scripts/eval-embeddings.mjs"]],
    "11": [["V2 · concurrencia 1", "docs/evidencia/nexo-v2-http-1.json"], ["V2 · concurrencia 3", "docs/evidencia/nexo-v2-http-3.json"], ["V2 · concurrencia 6", "docs/evidencia/nexo-v2-http-6.json"]]
  };
  const table = makeTable(["Paso", "Qué pide el proyecto", "Estado y evidencia", "Archivo"], evidenceRows.map(([n, title, requirement, status, finding, path]) => {
    const name = el("span", "ev-row-name");
    name.append(el("span", "ev-num", n), document.createTextNode(title));
    const button = action("Ver archivo", (event) => openFile(title, path, event.currentTarget), "ev-link-button");
    button.setAttribute("aria-label", "Ver archivo de " + title);
    let links = button;
    if (extraFiles[n]) {
      links = el("div", "ev-evidence-links");
      links.append(button);
      for (const [label, target] of extraFiles[n]) links.append(action(label, (event) => openFile(label, target, event.currentTarget), "ev-link-button"));
    }
    const state=el("div");
    state.append(el("strong","ev-status-text",status),el("p","ev-muted",finding));
    return [name, requirement, state, links];
  }), "Evidencia disponible para los doce componentes de evaluación");
  coverage.append(table);
  const project=section("Proyecto 4 · Router LLM con autoescalado","El objetivo es seleccionar el nivel de modelo según costo, tipo y complejidad. En este sitio puedes probar la selección y comparar su desempeño con enviar toda consulta al modelo premium.");
  const source = el("a", "ev-link", "Leer enunciado oficial");
  source.href = "https://github.com/arojaspa76/repo-diseno-infraestructura-escalable/blob/main/projects/Proyecto4_Cost_Optimized_LLM_Router.md";
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  const foot = el("div", "ev-actions");
  const demo=el("a","ev-btn ev-primary","Probar la selección de modelo");demo.href="#laboratorio/seleccion";
  const actual=el("a","ev-btn","Ver ensayo FinOps V4");actual.href="#experimentos";
  foot.append(demo,actual,source);project.append(foot);
  root.append(project, bundle, editables, coverage, renderCloudEvidence(), audit, resources);
}
