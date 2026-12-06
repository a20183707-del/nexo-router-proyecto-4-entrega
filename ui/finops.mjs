import { TIERS } from "../core/engine.mjs";

const ORDER = ["economy", "standard", "premium"];
const LABELS = { economy: "Económico", standard: "Estándar", premium: "Premium" };
const DEFAULT = { requests: 100000, inputTokens: 400, outputTokens: 150, mix: { economy: 60, standard: 30, premium: 10 } };
const EVIDENCE_URL = "/files/docs/evidencia/comparacion-v2.json";
const fmt = (n, min = 0, max = min) => n.toLocaleString("es-PE", { minimumFractionDigits: min, maximumFractionDigits: max });
const dollars = (n, min = 2, max = min) => "US$ " + fmt(n, min, max);
const perRequest = (n) => dollars(n, 6, 8);
const monthly = (n) => n > 0 && n < 0.01 ? dollars(n, 2, 8) : dollars(n);
const pct = (n) => n === null ? "Sin base" : fmt(n, 0, 2) + " %";

function inputError(message, field) {
  const error = new RangeError(message);
  error.field = field;
  throw error;
}
function integerValue(value, field, label, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    inputError(label + " debe ser un entero entre 0 y " + fmt(max) + ".", field);
  }
  return value;
}

export function estimateScenario({ requests, inputTokens, outputTokens, mix } = {}) {
  integerValue(requests, "requests", "El volumen mensual");
  integerValue(inputTokens, "inputTokens", "El promedio de tokens de entrada", 200000);
  integerValue(outputTokens, "outputTokens", "El promedio de tokens de salida", 200000);
  for (const tier of ORDER) {
    if (!Number.isFinite(mix?.[tier]) || mix[tier] < 0 || mix[tier] > 100) {
      inputError("El reparto de cada nivel debe estar entre 0 % y 100 %.", tier);
    }
  }
  const totalMix = ORDER.reduce((sum,tier) => sum + mix[tier], 0);
  if (Math.abs(100 - totalMix) > 1e-8) inputError("El reparto suma " + fmt(totalMix, 0, 8) + " %. Ajusta los tres niveles hasta llegar al 100 %.", "mix");
  const byTier = ORDER.map((tier) => {
    const { inputRate, outputRate, name } = TIERS[tier];
    const unitUsd = (inputTokens * inputRate + outputTokens * outputRate) / 1e6;
    const fraction = mix[tier] / 100;
    return {
      tier, model: name, sharePct: mix[tier], requestsProjected: requests * fraction,
      inputRateUsdPerMillion: inputRate, outputRateUsdPerMillion: outputRate, unitUsd,
      monthUsd: (requests * fraction) * unitUsd
    };
  });
  const unitUsd = byTier.reduce((sum,t) => sum + t.unitUsd * t.sharePct / 100, 0);
  const premiumUnitUsd = byTier.find(t => t.tier === "premium").unitUsd;
  const monthUsd = byTier.reduce((sum,t) => sum + t.monthUsd, 0);
  const premiumMonthUsd = requests * premiumUnitUsd;
  // The reference catalogue is monotonic. Remove roundoff near the all-premium equality.
  const savingsUsd = Math.max(0, premiumMonthUsd - monthUsd);
  return {
    requests, inputTokens, outputTokens, byTier, monthUsd, premiumMonthUsd, savingsUsd,
    savingsPct: premiumMonthUsd > 0 ? 100 * savingsUsd / premiumMonthUsd : null,
    unitUsd, premiumUnitUsd, marginalPerThousandUsd: 1000 * unitUsd
  };
}

export function scenarioCSV(report) {
  const rows = [
    ["grupo", "nivel", "variable", "unidad", "valor"],
    ["supuesto","","solicitudes_mensuales","solicitudes/mes",report.requests],
    ["supuesto","","entrada_media","tokens/solicitud",report.inputTokens],
    ["supuesto","","salida_media","tokens/solicitud",report.outputTokens]
  ];
  for (const t of report.byTier) {
    rows.push(
      ["catálogo",t.tier,"modelo_referencia","texto",t.model],
      ["supuesto",t.tier,"reparto","porcentaje",t.sharePct],
      ["catálogo",t.tier,"tarifa_entrada","USD/millón_tokens",t.inputRateUsdPerMillion],
      ["catálogo",t.tier,"tarifa_salida","USD/millón_tokens",t.outputRateUsdPerMillion],
      ["resultado",t.tier,"solicitudes_proyectadas","solicitudes/mes",t.requestsProjected],
      ["resultado",t.tier,"costo_unitario","USD/solicitud",t.unitUsd],
      ["resultado",t.tier,"gasto_mensual","USD/mes",t.monthUsd]
    );
  }
  rows.push(
    ["resultado","","gasto_router","USD/mes",report.monthUsd],
    ["resultado","","gasto_premium","USD/mes",report.premiumMonthUsd],
    ["resultado","","ahorro","USD/mes",report.savingsUsd],
    ["resultado","","ahorro_relativo","porcentaje",report.savingsPct ?? ""],
    ["resultado","","costo_marginal_unitario","USD/solicitud",report.unitUsd],
    ["resultado","","costo_marginal_por_mil","USD/1.000_solicitudes",report.marginalPerThousandUsd],
    ["método","","alcance","texto","Proyección; tarifas históricas de texto corto del catálogo demo, tokens constantes en cada nivel, sin cargos de infraestructura, impuestos, caché ni reintentos."]
  );
  return rows.map(r => r.map(c => '"' + String(c).replaceAll('"','""') + '"').join(",")).join("\r\n") + "\r\n";
}

const tag = (name, cls = "", value) => {
  const node = document.createElement(name);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
};
function panel(title, description) {
  const block = tag("section", "fin-panel");
  const head = tag("div", "fin-head");
  head.append(tag("h2", "", title));
  if (description) head.append(tag("p", "", description));
  block.append(head);
  return block;
}
function button(label, cls, click) {
  const node = tag("button", cls, label);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
}
function gridTable(headings, rows, caption) {
  const wrap = tag("div", "fin-table-wrap");
  const t = tag("table", "fin-table");
  t.append(tag("caption","fin-sr",caption));
  const h = t.createTHead().insertRow();
  headings.forEach(label => {const c=tag("th","",label); c.scope="col"; h.append(c);});
  const body = t.createTBody();
  for (const fields of rows) {
    const row = body.insertRow();
    fields.forEach((v,i) => {
      const cell = tag(i === 0 ? "th" : "td");
      if (!i) cell.scope = "row";
      if (v instanceof Node) cell.append(v); else cell.textContent = v;
      row.append(cell);
    });
  }
  wrap.append(t);
  return wrap;
}
function tile(name, amount, caption, accent = false) {
  const x = tag("div", accent ? "fin-metric fin-accent" : "fin-metric");
  x.append(tag("span", "fin-label",name),tag("strong","",amount),tag("span","fin-caption",caption));
  return x;
}
function bars(report) {
  const fig = tag("figure","fin-chart");
  fig.append(tag("figcaption","","Costo mensual por estrategia"));
  for (const [label,value,kind] of [["Mezcla del router",report.monthUsd,"adaptive"],["Todo a premium",report.premiumMonthUsd,"premium"]]) {
    const line = tag("div","fin-chart-line");
    const name = tag("span","fin-bar-label",label);
    const bar = tag("progress","fin-bar " + kind);
    bar.max = report.premiumMonthUsd || 1;
    bar.value = value;
    bar.setAttribute("aria-label",label);
    bar.setAttribute("aria-valuetext",monthly(value) + " al mes");
    line.append(name,tag("strong","",monthly(value)),bar);
    fig.append(line);
  }
  return fig;
}
function amountInput(key,label,value,details,percent=false) {
  const wrapper = tag("div","fin-field");
  const caption = tag("label","",label);
  const box = tag("input");
  box.type = "number";
  box.id = "fin-" + key;
  box.name = key;
  caption.htmlFor = box.id;
  box.value = String(value);
  box.min = "0";
  if (percent) box.max = "100";
  if (["inputTokens","outputTokens"].includes(key)) box.max = "200000";
  box.step = percent ? "any" : "1";
  box.inputMode = percent ? "decimal" : "numeric";
  box.required = true;
  const entry = tag("div","fin-entry");
  entry.append(box);
  if (percent) entry.append(tag("span","fin-unit","%"));
  wrapper.append(caption,entry);
  if (details) {
    const note = tag("small","",details);
    note.id = "fin-hint-" + key; box.setAttribute("aria-describedby",note.id); wrapper.append(note);
  }
  return { wrapper, box };
}
function saveCSV(report) {
  const url = URL.createObjectURL(new Blob(["\uFEFF",scenarioCSV(report)], {type:"text/csv;charset=utf-8"}));
  const a=tag("a");
  a.href=url; a.download="nexo-escenario-finops.csv";
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function showScenario(report) {
  const group = tag("div","fin-output");
  const tiles = tag("div","fin-metrics");
  tiles.append(
    tile("Con router adaptativo",monthly(report.monthUsd),"Según la mezcla indicada"),
    tile("Todo a premium",monthly(report.premiumMonthUsd),"Mismo volumen de tokens"),
    tile("Ahorro mensual",monthly(report.savingsUsd),report.savingsPct===null?"Porcentaje sin base de costo":pct(report.savingsPct)+" del caso premium",true)
  );
  const breakdown = tag("details","fin-details");
  breakdown.append(tag("summary","","Ver tarifas y desglose por nivel"));
  breakdown.append(gridTable(["Nivel","Tarifa entrada¹","Tarifa salida¹","Solicitudes/mes","US$/mes"],report.byTier.map(t=>[
    LABELS[t.tier],fmt(t.inputRateUsdPerMillion,2),fmt(t.outputRateUsdPerMillion,2),fmt(t.requestsProjected,0,2),fmt(t.monthUsd,2,8)
  ]),"Tarifas y gasto mensual por nivel"));
  breakdown.append(tag("p","fin-note","¹ Dólares por millón de tokens. Los porcentajes pueden dar volúmenes esperados fraccionarios."));
  const marginal = tag("p","fin-marginal");
  marginal.append(tag("strong","","Costo marginal. "),document.createTextNode("Una consulta adicional cuesta en promedio "+perRequest(report.unitUsd)+". Por cada 1.000 consultas adicionales, "+dollars(report.marginalPerThousandUsd,2,6)+" con la misma mezcla y longitud."));
  group.append(tiles,bars(report),marginal,breakdown);
  return group;
}
let lastInputs = null;
function calculator() {
  const outer = panel("¿Cuánto costaría tu carga?","Proyecta un mes de inferencia con el volumen y el reparto de solicitudes que esperas en tu operación.");
  const form = tag("form","fin-form");
  form.noValidate = true;
  const fields = {};
  const start = lastInputs || DEFAULT;
  function field(name,label,defaultValue,details,percent) {
    const value = amountInput(name,label,defaultValue,details,percent);
    fields[name]=value.box;
    return value.wrapper;
  }
  const numbers=tag("div","fin-grid");
  numbers.append(
    field("requests","Solicitudes por mes",start.requests),
    field("inputTokens","Tokens de entrada por consulta",start.inputTokens),
    field("outputTokens","Tokens de salida por consulta",start.outputTokens)
  );
  const mix = tag("fieldset","fin-mix");
  mix.append(tag("legend","","Reparto previsto por nivel"));
  const shares=tag("div","fin-grid");
  ORDER.forEach(t => shares.append(field(t,LABELS[t],start.mix[t],null,true)));
  mix.append(shares);
  const note = tag("p","fin-note","Todos los niveles usan la misma longitud media. El escenario admite hasta 200.000 tokens de entrada y de salida por consulta. Las tarifas históricas del catálogo corresponden a texto con contexto corto.");
  const err = tag("p","fin-error");
  err.id="fin-feedback"; err.setAttribute("role","status"); err.setAttribute("aria-live","polite");
  const results=tag("div"); results.setAttribute("aria-label","Proyección mensual");
  let report;
  const download = button("Descargar escenario CSV","fin-button",()=>{if(report)saveCSV(report);});
  function update() {
    for (const x of Object.values(fields)) x.removeAttribute("aria-invalid");
    try {
      const values = Object.fromEntries(Object.entries(fields).map(([key,x]) => [key,x.value.trim()===""?NaN:x.valueAsNumber]));
      const input = {requests:values.requests,inputTokens:values.inputTokens,outputTokens:values.outputTokens,mix:Object.fromEntries(ORDER.map(t=>[t,values[t]]))};
      report=estimateScenario(input);
      lastInputs = input;
      results.replaceChildren(showScenario(report));
      err.textContent="";download.disabled=false;
    } catch(error) {
      report=null; results.replaceChildren(); download.disabled=true;
      err.textContent=error.message;
      const keys = error.field==="mix" ? ORDER : [error.field];
      for(const key of keys) fields[key]?.setAttribute("aria-invalid","true");
    }
  }
  const actions=tag("div","fin-actions");
  actions.append(download,tag("small","","Cálculo en USD. Incluye únicamente tokens de inferencia."));
  form.append(numbers,mix,note,err,results,actions);
  form.addEventListener("input",update);
  form.addEventListener("submit", e=>{e.preventDefault();update();});
  outer.append(form);
  update();
  return outer;
}

function validVersion(stats, count, tiers) {
  if (!stats || !Number.isInteger(stats.correct) || stats.correct < 0 || stats.correct > count ||
      !Number.isFinite(stats.macroF1Pct) || stats.macroF1Pct < 0 || stats.macroF1Pct > 100 ||
      !Number.isFinite(stats.accuracyPct) || !Array.isArray(stats.errors) ||
      !Array.isArray(stats.confusion) || stats.confusion.length!==tiers.length) return false;
  if (stats.confusion.some(row => !Array.isArray(row) || row.length!==tiers.length || row.some(n=>!Number.isInteger(n) || n<0))) return false;
  const total=stats.confusion.flat().reduce((a,b)=>a+b,0);
  return total===count && stats.confusion.reduce((sum,row,index)=>sum+row[index],0)===stats.correct && stats.errors.length===count-stats.correct;
}
export function heldoutDataset(report) {
  const item = report?.datasets?.find(set=>set.id==="v2-holdout");
  const tiers = report?.tiers;
  if (!Array.isArray(tiers) || tiers.length !== 3 || new Set(tiers).size!==3 ||
      tiers.some(t=>!ORDER.includes(t)) || !item || !Number.isInteger(item.count) || item.count<=0 ||
      !validVersion(item.v1,item.count,tiers) || !validVersion(item.v2,item.count,tiers)) {
    throw Error("El informe de evaluación tiene datos incompletos.");
  }
  return { item, tiers };
}
function matrix(title,stats,tiers) {
  const area = tag("div","fin-matrix");
  area.append(tag("h3","",title));
  const rows=stats.confusion.map((row,i)=>[
    LABELS[tiers[i]],...row.map((n,j)=> {
      const el=tag("span",i===j?"fin-diag":(n ? "fin-error-count" : "fin-zero"),String(n));
      return el;
    })
  ]);
  area.append(gridTable(["Esperado",...tiers.map(t=>LABELS[t])],rows,"Matriz de confusión de " + title + ". Filas de nivel esperado y columnas de nivel elegido."));
  return area;
}
function measuredData(report) {
  const {item,tiers} = heldoutDataset(report);
  const block = tag("div","fin-held-results");
  block.append(tag("p","fin-held-intro",item.count + " consultas etiquetadas del conjunto reservado. Se comparan las decisiones adaptativas de ambas versiones en los mismos casos."));
  const delta = item.v2.macroF1Pct-item.v1.macroF1Pct;
  const metrics=tag("div","fin-metrics");
  metrics.append(
    tile("Macro-F1 de V1",pct(item.v1.macroF1Pct),item.v1.correct+" de "+item.count+" aciertos"),
    tile("Macro-F1 de V2",pct(item.v2.macroF1Pct),item.v2.correct+" de "+item.count+" aciertos"),
    tile("Cambio de macro-F1",(delta > 0 ? "+" : "") + fmt(delta,0,2) + " pp","Puntos porcentuales entre versiones",true)
  );
  const matrices=tag("div","fin-matrices");
  matrices.append(matrix("Clasificador V1",item.v1,tiers),matrix("Clasificador V2",item.v2,tiers));
  const methods=tag("p","fin-note","Filas: nivel esperado. Columnas: nivel elegido. La diagonal reúne los aciertos. Macro-F1 promedia el F1 de los tres niveles con idéntico peso.");
  const summary = tag("p","fin-case");
  const firstError = item.v2.errors[0];
  if (firstError) {
    summary.append(tag("strong","","Ejemplo de desacierto de V2. "), document.createTextNode("«" + firstError.prompt + "» El nivel esperado era " + LABELS[firstError.expectedTier].toLowerCase() + " y el router eligió " + LABELS[firstError.selectedTier].toLowerCase() + "."));
  } else {
    summary.textContent = "V2 acertó todos los niveles de este conjunto. La capacidad de generalizar a otro dominio requiere un banco independiente.";
  }
  const errors=tag("details","fin-details");
  errors.append(tag("summary","","Consultar errores de clasificación"));
  for (const [name,stats] of [["V2",item.v2],["V1",item.v1]]) {
    const n = stats.errors.length;
    errors.append(tag("h3","fin-subheading",name+" · "+n+(n===1?" error":" errores")));
    if (!n) errors.append(tag("p","fin-note","Todos los niveles elegidos coincidieron con las etiquetas de este conjunto."));
    else errors.append(gridTable(["Consulta","Nivel esperado","Nivel elegido"],stats.errors.map(c=>[
      c.prompt,LABELS[c.expectedTier],LABELS[c.selectedTier]
    ]),"Decisiones incorrectas de "+name));
  }
  const source=tag("a","fin-link","Descargar evidencia de la comparación (JSON)");
  source.href=EVIDENCE_URL; source.download="comparacion-v2.json";
  block.append(metrics,matrices,methods,summary,errors,source);
  return block;
}
let cachedHeldout;
function measuredSection() {
  const section=panel("Evaluación con consultas reservadas","Esta medición usa las etiquetas del conjunto de prueba y se mantiene independiente de los supuestos de costo.");
  const body=tag("div","fin-held");
  const status=tag("p","fin-note","Cargando evaluación…");
  status.setAttribute("role","status");
  body.append(status);section.append(body);
  async function load() {
    try {
      if (!cachedHeldout) {
        const res=await fetch(EVIDENCE_URL,{credentials:"same-origin"});
        if (!res.ok) throw Error();
        const json=await res.json();
        heldoutDataset(json);
        cachedHeldout=json;
      }
      body.replaceChildren(measuredData(cachedHeldout));
    } catch {
      body.replaceChildren(tag("p","fin-error","La evidencia de comparación no está disponible en este momento."),button("Volver a cargar la evidencia","fin-button",load));
    }
  }
  void load();
  return section;
}
export function renderFinops(container) {
  const surface = tag("div","fin");
  surface.append(calculator(),measuredSection());
  container.replaceChildren(surface);
}
