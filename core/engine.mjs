import { calibratedRoute } from "./balanced/router.mjs";
import { semanticMatch } from "./semantic/router.mjs";

// Illustrative USD rates per million tokens for short-context text. The demo never bills.
export const TIERS = Object.freeze({
  economy: Object.freeze({ id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", tier: "economy", label: "Económico", inputRate: 0.10, outputRate: 0.40 }),
  standard: Object.freeze({ id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", tier: "standard", label: "Intermedio", inputRate: 0.30, outputRate: 2.50 }),
  premium: Object.freeze({ id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", tier: "premium", label: "Premium", inputRate: 1.25, outputRate: 10.00 }),
});

export const STRATEGIES = Object.freeze(["adaptive", "economy", "standard", "premium"]);
export const MAX_PROMPT_LENGTH = 12000;
export const DEFAULT_THRESHOLDS = Object.freeze({ standardThreshold: 35, premiumThreshold: 70 });

const normalize = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function validatePrompt(prompt) {
  if (typeof prompt !== "string" || !prompt.trim()) throw new RangeError("Escribe una consulta.");
  if (prompt.length > MAX_PROMPT_LENGTH) throw new RangeError("La consulta admite hasta 12 000 caracteres.");
  return prompt.trim();
}

const reasoning = /\b(analiz(?:a|ar|e)|analisis|evalu(?:a|ar|e)|compar(?:a|ar|e)|contrast(?:a|ar)|justific(?:a|ar)|diagnostic(?:a|ar|o)|determina(?:r)?|investiga(?:r)?|optimiza(?:r)?|prioriza(?:r)?|dimensiona(?:r)?|deduce|demuestra|razona(?:r)?|argumenta(?:r)?|compare|analy[sz]e|assess|evaluate|diagnose|justify|troubleshoot|optimi[sz]e|trade.?offs?|root cause|causa raiz|analiza[rm]e)\b/;
const generate = /\b(redact(?:a|ar|e)|escrib(?:e|ir|a)|gener(?:a|ar|e)|cre(?:a|ar|e)|prepar(?:a|ar|e)|elabor(?:a|ar|e)|propon(?:er|me)?|propone|tradu(?:ce|cir|zca)|resum(?:e|ir|a)|sintetiza|reformula|transforma|reescrib(?:e|ir)|convierte|enumera|lista(?:r)?|sugier(?:e|eme)|draft|write|compose|prepare|generate|summari[sz]e|translate|rewrite|create|resumen|guion|plantilla)\b/;
const design = /\b(disen(?:a|ar|e|o)|design|planifica(?:r)?|arquitectura|architecture)\b/;
const technicalDesign = /\b(arquitectura|architecture|red(?:es)?|enlace|satelital|infraestructura|failover|distribuid[oa]|sistema|escala(?:ble|bilidad)|escalamiento|resilien\w*|redundan\w*|migracion|capacidad|telemetria|centros? de datos|recuperacion ante desastres)\b/;
const calculations = /\b(calcul(?:a|ar|e)|estima(?:r)?|calculate|estimate|modela(?:r)?|simula(?:r)?)\b/;
const manyFactors = /\b(costo|coste|presupuesto|latencia|rendimiento|cobertura|atenuacion|disponibilidad|riesgo|seguridad|capacidad|SLA|ancho de banda|perdida|potencia|margen|consumo|carga|distancia|egreso|jurisdiccion|mantenibilidad)\b/gi;
const inquiry = /\b(que es|que son|que significa|que mide|cual es|cuales son|para que sirve|como se define|define|definicion|explica(?:me)?|dime|who is|what is|what are|define|meaning of|what does)\b/;
const advanced = /\b(paso a paso|bajo (?:las |estas )?restricciones|sujeto a|trade.?offs?|multiples (?:escenarios|restricciones)|varios escenarios|pros y contras|ventajas y (?:desventajas|limitaciones)|arbol de decisiones|breakeven|punto de equilibrio|sustenta|argumentos a favor|causa (?:mas )?probable|causas probables|hipotesis|elegirias|recomendarias|mas conveniente|conviene|tomarias|criterios de decision)\b/;
const development = /\b(implementa(?:r)?|programa(?:r)?|desarrolla(?:r)?|codifica(?:r)?|escribe (?:un )?(?:script|codigo|algoritmo))\b/;

function getThresholds(options) {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new RangeError("Opciones de clasificación inválidas.");
  const { standardThreshold = DEFAULT_THRESHOLDS.standardThreshold, premiumThreshold = DEFAULT_THRESHOLDS.premiumThreshold } = options;
  if (!Number.isInteger(standardThreshold) || !Number.isInteger(premiumThreshold) ||
      standardThreshold < 1 || premiumThreshold > 100 || standardThreshold >= premiumThreshold) {
    throw new RangeError("Los umbrales deben ser enteros entre 1 y 100, con el intermedio por debajo del premium.");
  }
  return { standardThreshold, premiumThreshold };
}

function getInstruction(text) {
  // A document being summarized or translated may itself contain analytical imperatives.
  // Evaluate instructions before the source-text delimiter to avoid routing on quoted material.
  const preamble = text.split(/(?:\n\s*\n|:\s|\btexto\s*:\s*)/, 1)[0];
  return generate.test(preamble) && preamble.length < text.length ? preamble : text;
}

// The calculators accept explicit engineering quantities. They never call a provider.
const quantitativeAction = /\b(calcula\w*|estim[ae]r?|determina\w*|compara\w*|cuant[oa]s?|tardara|demorara|que tiempo|tiempo necesario|cual (?:seria|es)|que (?:indisponibilidad|disponibilidad)|a cuanto equivale)\b/;
const slaTerms = /\b(sla|indisponibilidad|disponibilidad|tiempo (?:de caida|fuera de servicio)|inactividad)\b/;
const transferTerms = /\b(transfer\w*|descarg\w*|subir|subida|copiar|copia|enviar|envio|transmitir|transmision)\b/;
const rfTerms = /\b(fspl|perdida (?:de |en )?espacio libre|atenuacion (?:de |en )?espacio libre|presupuesto de enlace|margen de enlace|potencia recibida)\b/;
const initialTeaching = /^(?:por favor\s*[,.:]?\s*)?(?:que (?:es|son|significa)|define|definicion|explica(?:me)? (?:que|como|el concepto)|como (?:se )?(?:calcula|funciona)|dame (?:la |una )?formula)\b/;
const initialWriting = /\b(?:redacta|resume|resumen de|escribe|escribir|reescribe|traduce|traduccion|guion|redaccion|genera (?:un|una)|crea (?:un|una)|prepara (?:una? )?(?:plan|informe|mensaje|correo)|elabora (?:una? )?(?:plan|informe|mensaje|correo))\b/;
// A single comma or dot acts as a decimal sign. Distinct separators or grouped spaces
// support unambiguous thousands (1.024,5 / 1,024.5 / 1 024,5) in either locale.
const amountPattern = String.raw`(?<![\p{L}\d.,+−-])([+−-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:,\d{3})+\.\d+|\d+(?:[.,]\d+)?))`;
function numberValue(value) {
  let plain = value.replace(/[ \u00a0\u202f]/g, "").replace("−", "-");
  if (plain.includes(",") && plain.includes(".")) {
    const decimalComma = plain.lastIndexOf(",") > plain.lastIndexOf(".");
    plain = decimalComma ? plain.replaceAll(".", "") : plain.replaceAll(",", "");
  }
  return Number(plain.replace(",", "."));
}
const numericFormat = new Intl.NumberFormat("es-PE", {maximumFractionDigits: 5, useGrouping: false});
// Standardize the decimal comma in our Spanish mathematical output independently of host locale.
const fmt = value => numericFormat.format(value).replace(".", ",");

function quantitativeDomain(prompt) {
  const text = normalize(prompt).replace(/^[\s¿¡"'“]+/, "");
  const instruction = getInstruction(text);
  if (initialTeaching.test(instruction) || initialWriting.test(instruction) || !quantitativeAction.test(instruction)) return null;
  // Availability and bandwidth can be incidental attributes in a commercial comparison.
  // Require a direct numerical request if its main object is price or another deliverable.
  if (/\b(compara\w*|calcula\w*|estima\w*)\s+(?:(?:el|la|los|las)\s+)?(?:precios?|costos?|costes?|tarifas?|contratos?|facturas?|gastos?)\b/.test(instruction)
      && !/\b(?:calcula\w*|estima\w*|determina\w*)\s+(?:(?:el|la)\s+)?(?:indisponibilidad|disponibilidad|tiempo|duracion|fspl|potencia|margen)\b/.test(instruction)) return null;
  if (slaTerms.test(instruction) && /\b(indisponibilidad|caida|inactividad|disponibilidad|fuera de servicio)\b/.test(instruction)) {
    if (/\b(cuant[oa]s?|calcul\w*|estima\w*|determina\w*|cual (?:seria|es)|que)\b[^.?!]{0,80}\b(indisponibilidad|disponibilidad|inactividad|caida|fuera de servicio)\b/.test(instruction)
      || /\b(indisponibilidad|disponibilidad|inactividad|caida|sla)\b[^.?!]{0,60}\b(tiempo|minutos|horas)\b/.test(instruction)
      || (/\bcompar\w*\b/.test(instruction) && /%/.test(instruction) && /\b(caida|indisponibilidad|disponibilidad)\b/.test(instruction))) return "sla";
  }
  if (transferTerms.test(instruction) && /\b(tiempo|tard\w*|demor\w*|duraci[oó]n|cuant[oa]s? (?:segundos|minutos|horas))\b/.test(instruction)) return "transfer";
  if (rfTerms.test(instruction)) return "radio";
  return null;
}

function missing(message) {
  return {answerKind: "missing-input", answer: message};
}

function valuesWithUnit(text, unit) {
  return [...text.matchAll(new RegExp(amountPattern + String.raw`\s*(${unit})`, "giu"))].map(match => ({
    value: numberValue(match[1]), unit: match[2], index: match.index, end: match.index + match[0].length,
  }));
}

function slaCalculation(text) {
  if (/\b(serie|paralelo|combinad[oa]|redundancia|dependientes|independientes|compuest[oa])\b/.test(text)) {
    return missing("Para disponibilidad conjunta se necesita la topología y la dependencia entre fallas. El cálculo de esta versión compara ofertas individuales.");
  }
  const percentages = valuesWithUnit(text, "%");
  const periods = valuesWithUnit(text, String.raw`(?:dias?|semanas?|horas?|minutos?|min|h|mes(?:es)?|anos?)\b`);
  if (/\b(penalidad|descuento|bonificacion|eficiencia|impuesto|disponibilidad de horario|horario laboral|solo dias habiles|exclu\w*|mantenimiento programado)\b/.test(text)) {
    return missing("Para evaluar un SLA con condiciones adicionales, indica por separado el porcentaje de disponibilidad y el período de servicio computable después de las exclusiones.");
  }
  // Prefer an explicitly stated numerical period. An outage measurement is never the reporting period.
  const isOutage = qty => /^\s*(?:continua\s+)?(?:de\s+)?(?:caida|inactividad|indisponibilidad|interrupcion|fuera de servicio)\b/.test(text.slice(qty.end))
    || /(?:caida|indisponibilidad|inactividad|interrupcion)(?:\s+(?:total|acumulada|fue|duro|de|durante|por|es))*\s*[:=]?\s*$/.test(text.slice(Math.max(0, qty.index - 45), qty.index));
  const outages = periods.filter(isOutage);
  const windows = periods.filter(qty => !isOutage(qty));
  const timeMultiplier = unit => unit.startsWith("dia") ? 1440 : unit.startsWith("semana") ? 10080 : unit.startsWith("h") ? 60 : unit.startsWith("min") ? 1 : unit.startsWith("mes") ? 43200 : 525600;
  let windowMinutes, windowDescription;
  if (windows.length > 1) return missing("Se detectaron varios períodos. Indica un solo período de evaluación, por ejemplo 30 días.");
  if (windows.length === 1) {
    const {value, unit} = windows[0];
    windowMinutes = value * timeMultiplier(unit);
    windowDescription = `${fmt(value)} ${unit.replace("dia","día").replace("ano","año")}`;
    if (unit.startsWith("mes")) windowDescription += " (convención de 30 días por mes)";
    if (unit.startsWith("ano")) windowDescription += " (convención de 365 días por año)";
  } else if (/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|bisiesto)\b/.test(text)) {
    return missing("Indica los días exactos del período de calendario, por ejemplo 28 o 29 días para febrero.");
  } else if (/\b(mes|mensual(?:es)?|al mes)\b/.test(text)) {
    windowMinutes = 43200; windowDescription = "1 mes convencional de 30 días";
  } else if (/\b(ano|anual(?:es)?)\b/.test(text)) {
    windowMinutes = 525600; windowDescription = "1 año convencional de 365 días";
  } else if (/\b(semanal(?:es)?|semana)\b/.test(text)) {
    windowMinutes = 10080; windowDescription = "1 semana de 7 días";
  } else if (/\b(diari[oa]s?|por dia|al dia)\b/.test(text)) {
    windowMinutes = 1440; windowDescription = "1 día";
  }
  if (windowMinutes === undefined || !(windowMinutes > 0) || !Number.isFinite(windowMinutes)) {
    return missing("Falta un período de evaluación positivo. Indica, por ejemplo, 30 días o 1 año; para medir disponibilidad observada, añade los minutos de caída.");
  }
  if (outages.length > 0) {
    if (percentages.length || outages.length !== 1) return missing("Para calcular disponibilidad observada, indica un solo tiempo total de caída y un período de evaluación, sin mezclar porcentajes de ofertas.");
    const outageMinutes = outages[0].value * timeMultiplier(outages[0].unit);
    if (outageMinutes < 0 || outageMinutes > windowMinutes) return missing("El tiempo de caída debe estar entre cero y la duración total del período.");
    const availabilityPct = 100 * (1 - outageMinutes / windowMinutes);
    return {answerKind: "calculation", calculation: {type:"observed-availability", windowMinutes, outageMinutes, availabilityPct},
      answer: `Disponibilidad observada: ${fmt(availabilityPct)} %.\nA = (1 − minutos de caída / minutos del período) × 100 = (1 − ${fmt(outageMinutes)} / ${fmt(windowMinutes)}) × 100.\nPeríodo computado: ${windowDescription}, con servicio continuo durante todo el período.`};
  }
  if (!percentages.length || percentages.some(p => p.value < 0 || p.value > 100)) {
    return missing("Indica la disponibilidad de cada opción como porcentaje entre 0 y 100, o el tiempo total de caída para calcular una disponibilidad observada.");
  }
  if (!/\b(disponibilidad|sla)\b/.test(text)
      || /%\s*(?:de\s+)?(?:indisponibilidad|caida|inactividad)\b/.test(text)
      || /\b(tasa de (?:caida|fall[oa]s)|porcentaje de (?:caida|indisponibilidad)|indisponibilidad (?:es |del? )?\d)\b/.test(text)) {
    return missing("Aclara si el porcentaje expresa disponibilidad o indisponibilidad. El comparador de SLA recibe porcentajes de disponibilidad.");
  }
  const offers = percentages.map(p => ({availabilityPct:p.value, downtimeMinutes: windowMinutes * ((100 - p.value) / 100)}));
  const rankings = [...offers].sort((a,b) => b.availabilityPct - a.availabilityPct);
  const differenceMinutes = rankings.at(-1).downtimeMinutes - rankings[0].downtimeMinutes;
  const lines = offers.map(({availabilityPct, downtimeMinutes},i) => `Opción ${i+1} · ${fmt(availabilityPct)} %: ${fmt(downtimeMinutes)} minutos de caída permitidos.`);
  if (offers.length > 1) {
    lines.push(differenceMinutes > 0
      ? `Si se prioriza la continuidad del servicio, el mayor compromiso es ${fmt(rankings[0].availabilityPct)} %. Frente al menor, permite ${fmt(differenceMinutes)} minutos menos de caída por período.`
      : "Las opciones permiten el mismo tiempo de caída.");
  }
  return {answerKind:"calculation", calculation:{type:"sla-downtime",windowMinutes,offers,differenceMinutes},
    answer: `${lines.join("\n")}\n\nMinutos permitidos = minutos del período × (1 − disponibilidad / 100). Período: ${windowDescription} (${fmt(windowMinutes)} min), servicio 24×7. Es el límite correspondiente al SLA; la caída real requiere mediciones.`};
}

const sizeUnit = String.raw`(?:[kKMGT]i?(?:bits?|bytes?|[Bb])|bytes?|bits?)`;
function bitsPerUnit(unit) {
  if (/^bytes?$/i.test(unit)) return 8;
  if (/^bits?$/i.test(unit)) return 1;
  const exponent = "KMGT".indexOf(unit[0].toUpperCase()) + 1;
  return (/^[KMGT]i/i.test(unit) ? 1024 : 1000) ** exponent * ((unit.endsWith("B") || /bytes?$/i.test(unit)) ? 8 : 1);
}

function transferCalculation(prompt) {
  // Keep the original B/b while stripping accents. Mb/s and MB/s differ by a factor of eight.
  const raw = prompt.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const quantities = [...raw.matchAll(new RegExp(amountPattern + String.raw`\s*(${sizeUnit})(ps|\s*\/\s*s|\s+por\s+segundo)?\b`, "giu"))];
  const sizes = quantities.filter(q => !q[3]);
  const rates = quantities.filter(q => q[3]);
  if (sizes.length !== 1 || !rates.length) return missing("Indica exactamente un tamaño y al menos una tasa, con unidades explícitas. Ejemplo: 2 GB a 100 Mbps. Distingue MB (megabytes) de Mb (megabits).");
  if (quantities.some(q => !(numberValue(q[1]) > 0))) return missing("El tamaño y las tasas de transferencia deben ser positivos.");
  const lower = normalize(raw);
  const percentages = valuesWithUnit(lower, "%");
  const efficiency = percentages[0]?.value ?? 100;
  if (percentages.length > 1 || (percentages.length && !/\beficiencia\b/.test(lower)) || !(efficiency > 0 && efficiency <= 100)
      || /\b(compre\w*|retransmisiones|overhead|sobrecarga|horario|paralelo|simultane\w*|agrega\w*)\b/.test(lower)
      || (!percentages.length && /\beficiencia\b/.test(lower))) {
    return missing("Para el cálculo, indica el tamaño final en tránsito y una tasa efectiva, o una tasa nominal con un único porcentaje de eficiencia mayor que 0 y hasta 100. Cada tasa se evalúa por separado.");
  }
  const quantityBits = numberValue(sizes[0][1]) * bitsPerUnit(sizes[0][2]);
  const results = rates.map(rate => {
    const rateBps = numberValue(rate[1]) * bitsPerUnit(rate[2]);
    return {rateBps, seconds: quantityBits / (rateBps * efficiency / 100)};
  });
  if ([quantityBits, ...results.flatMap(r => [r.rateBps,r.seconds])].some(n => !Number.isFinite(n))) return missing("Las magnitudes exceden el rango admitido.");
  const lines = results.map(({seconds},i) => `A ${rates[i][0].trim()}: ${fmt(seconds)} s (${fmt(seconds/60)} min).`);
  return {answerKind:"calculation",calculation:{type:"transfer-time",sizeBits:quantityBits,efficiencyPct:efficiency,rates:results},
    answer: `${lines.join("\n")}\n\nTiempo (s) = tamaño en bits / (tasa en bit/s × eficiencia). Tamaño: ${fmt(quantityBits)} bits. Eficiencia: ${fmt(efficiency)} %${percentages.length ? " declarada" : ", límite teórico con tasa constante y sin sobrecarga"}. Se usan prefijos decimales para GB/MB y binarios para GiB/MiB.`};
}

function radioCalculation(text) {
  const distances = valuesWithUnit(text, String.raw`(?:km|m)\b`);
  const frequencies = valuesWithUnit(text, String.raw`(?:ghz|mhz|khz|hz)\b`);
  if (distances.length !== 1 || frequencies.length !== 1 || !(distances[0].value > 0) || !(frequencies[0].value > 0)) return missing("Indica una distancia de trayecto positiva (km o m) y una frecuencia positiva (GHz, MHz, kHz o Hz).");
  const meters = distances[0].value * (distances[0].unit === "km" ? 1000 : 1);
  const frequencyHz = frequencies[0].value * ({ghz:1e9,mhz:1e6,khz:1e3,hz:1}[frequencies[0].unit]);
  const fsplDb = 20 * Math.log10(4 * Math.PI * meters * frequencyHz / 299792458);
  if (!Number.isFinite(fsplDb) || fsplDb <= 0) return missing("La pérdida en espacio libre requiere una distancia válida para propagación en campo lejano. Revisa distancia y frecuencia.");
  const budget = /\b(presupuesto de enlace|potencia recibida|margen de enlace)\b/.test(text);
  const calculation = {type: budget ? "link-budget" : "free-space-loss", distanceM: meters, frequencyHz, fsplDb};
  const lines = [`Pérdida de espacio libre (FSPL): ${fmt(fsplDb)} dB.`, `FSPL = 20 log₁₀(4πdf/c), con d = ${fmt(meters)} m, f = ${fmt(frequencyHz)} Hz y c = 299792458 m/s.`];
  if (budget) {
    const parameter = (key, unit) => [...text.matchAll(new RegExp(String.raw`\b(?:${key})\s*(?:de\s+|=\s*|:\s*)?` + amountPattern + String.raw`\s*${unit}\b`, "gu"))];
    const fields = [
      ["txDbm", "Ptx en dBm", "ptx|potencia (?:de (?:transmision|transmisor)|tx)", "dbm"],
      ["gtxDbi", "Gtx en dBi", "gtx|ganancia (?:de antena )?tx", "dbi"],
      ["grxDbi", "Grx en dBi", "grx|ganancia (?:de antena )?rx", "dbi"],
      ["lossesDb", "pérdidas adicionales agregadas en dB (escribe 0 dB si se omiten)", "perdidas adicionales(?: agregadas)?|otras perdidas", "db"],
    ];
    const wantsMargin = /\bmargen\b/.test(text);
    if (wantsMargin) fields.push(["sensitivityDbm","sensibilidad en dBm","sensibilidad(?: (?:del receptor|rx))?","dbm"]);
    const absent = [];
    for (const [key,label,pattern,unit] of fields) {
      const matches = parameter(pattern,unit);
      if (matches.length !== 1 || !Number.isFinite(numberValue(matches[0][1]))) absent.push(label);
      else calculation[key] = numberValue(matches[0][1]);
    }
    if (absent.length) return missing(`Para completar el presupuesto, indica un único valor para: ${absent.join(", ")}. Con los datos disponibles, FSPL = ${fmt(fsplDb)} dB.`);
    if (calculation.lossesDb < 0) return missing("Expresa las pérdidas adicionales como atenuación positiva, o 0 dB si se omiten.");
    calculation.rxDbm = calculation.txDbm + calculation.gtxDbi + calculation.grxDbi - fsplDb - calculation.lossesDb;
    lines.push(`Potencia recibida = Ptx + Gtx + Grx − FSPL − pérdidas adicionales = ${fmt(calculation.rxDbm)} dBm.`);
    if (wantsMargin) {
      calculation.marginDb = calculation.rxDbm - calculation.sensitivityDbm;
      lines.push(`Margen sobre la sensibilidad del receptor = Prx − sensibilidad = ${fmt(calculation.marginDb)} dB.`);
    }
  }
  lines.push("Modelo de espacio libre en campo lejano y con línea de vista. La atenuación por obstáculos, lluvia y cables debe considerarse por separado.");
  return {answerKind:"calculation",calculation,answer:lines.join("\n")};
}

function solveQuantitative(domain,prompt) {
  switch (domain) {
    case "sla": return slaCalculation(normalize(prompt));
    case "transfer": return transferCalculation(prompt);
    case "radio": return radioCalculation(normalize(prompt));
    default: return null;
  }
}

function inferIntent(text) {
  const words = text.match(/[\p{L}\p{N}]+/gu) || [];
  const instruction = getInstruction(text);
  const dimensions = [...new Set((instruction.match(manyFactors) || []).map((w) => w.toLowerCase()))];
  const hasGeneration = generate.test(instruction);
  const hasInquiry = inquiry.test(instruction);
  const hasDesign = design.test(instruction);
  const complexDesign = hasDesign && technicalDesign.test(instruction) && (!hasInquiry || advanced.test(instruction));
  const hasAnalysis = reasoning.test(instruction) || advanced.test(instruction);
  const localCalculation = quantitativeDomain(text);
  const engineeringCalculation = localCalculation || calculations.test(instruction) && (dimensions.length > 1 || /\b(presupuesto de enlace|fresnel|eb[ /]n0|retorno de inversion|disponibilidad combinada)\b/.test(instruction));
  const hasCoding = development.test(instruction);
  let queryType = "simple", score = 12, reason = "La consulta admite una respuesta breve o factual.";
  if (hasAnalysis || complexDesign || engineeringCalculation) {
    queryType = "reasoning"; score = 76;
    reason = complexDesign ? "Solicita diseñar una solución técnica." : engineeringCalculation ? "Requiere un cálculo técnico con parámetros relacionados." : "Solicita análisis, diagnóstico o una decisión justificada.";
  } else if (hasGeneration || (hasDesign && !hasInquiry) || hasCoding) {
    queryType = "generation"; score = 46;
    reason = hasCoding ? "Pide producir código o un procedimiento." : "Solicita redactar, transformar o producir contenido.";
  } else if (!hasInquiry && words.length > 80) {
    queryType = "generation"; score = 36;
    reason = "El texto extenso sin una pregunta factual explícita requiere síntesis.";
  }
  const reasons = [reason];
  if (dimensions.length > 1) {
    score += Math.min(9, dimensions.length * 2);
    reasons.push("Combina variables como " + dimensions.slice(0, 3).join(", ") + ".");
  }
  if (words.length >= 45) {
    score += Math.min(12, Math.floor(words.length / 30));
    reasons.push("La extensión del contexto aumenta la complejidad.");
  }
  if (queryType === "reasoning" && hasGeneration) {
    score += 5;
    reasons.push("Además del análisis, pide elaborar un entregable.");
  }
  return { score: Math.min(100, score), queryType, reasons };
}

// A fixed, independently authored training corpus. Evaluation examples never enter these vectors.
// Cosine similarity is lexical evidence, not a semantic-model confidence or probability.
const training = {
  simple: [
    "Significado de una sigla técnica y definición breve de un término.",
    "Necesito saber qué representa este indicador y en qué unidad se expresa.",
    "Cuál es el nombre del protocolo y para qué se utiliza normalmente.",
    "Una aclaración puntual sobre el concepto de direccionamiento.",
    "En una frase dime la función del dispositivo de acceso.",
    "Cuál es el puerto por defecto y el significado de la abreviatura.",
    "Identifica la unidad de medida de esta señal.",
    "What does the abbreviation mean and what is its definition?",
  ],
  generation: [
    "Necesito una carta para comunicar al personal un cambio de horario.",
    "Un borrador de correo que informe a los clientes del traslado de oficina.",
    "Dame una versión más breve y cordial del siguiente párrafo.",
    "Pasa el informe técnico a lenguaje sencillo para una circular.",
    "Quiero una minuta con acuerdos y pendientes a partir de estas notas.",
    "Ayúdame con una presentación para el equipo, con título y tres viñetas.",
    "Me haría falta una plantilla de mensaje de bienvenida para nuevos usuarios.",
    "A short announcement and a draft message for the newsletter.",
  ],
  reasoning: [
    "Ante la falla intermitente hay dos hipótesis rivales. ¿Cuál explica mejor la evidencia?",
    "Elegir entre una topología centralizada y una distribuida bajo restricciones presupuestarias.",
    "Averigua por qué aumenta el retardo solamente cuando el tráfico alcanza el máximo.",
    "Cómo equilibrar el consumo de energía frente a los objetivos de disponibilidad.",
    "De dos alternativas con ventajas opuestas, necesito una decisión con criterios explícitos.",
    "Busca el cuello de botella que explica el patrón de degradación observado.",
    "Si la demanda se duplica y el presupuesto disminuye, qué opción resultaría sostenible.",
    "Find the best compromise between recovery time and storage cost given these constraints.",
  ],
};
const stopWords = new Set(("a al ante aquel a partir con contra cual cuando de del el en entre es esa ese esta este hay la las le lo los me mi o para pero por que se si sin sobre su sus te tres tu un una unas unos y a an and as at by for from in is it its of on or so the then to what which with").split(" "));

function termCounts(text) {
  const counts = new Map();
  for (let term of normalize(text).match(/[a-z0-9]+/g) || []) {
    if (term.length < 3 || stopWords.has(term)) continue;
    if (term.length > 5 && term.endsWith("s")) term = term.slice(0, -1);
    counts.set(term, 1 + (counts.get(term) || 0));
  }
  return counts;
}

function unitVector(counts, idfs) {
  const vector = new Map();
  let squaredNorm = 0;
  for (const [term, count] of counts) {
    if (!idfs.has(term)) continue;
    const weight = (1 + Math.log(count)) * idfs.get(term);
    vector.set(term, weight);
    squaredNorm += weight * weight;
  }
  const norm = Math.sqrt(squaredNorm);
  for (const [term, weight] of vector) vector.set(term, weight / norm);
  return vector;
}

function compileTraining() {
  const entries = Object.entries(training).flatMap(([type, samples]) => samples.map((sample) => ({type, counts: termCounts(sample)})));
  const idfs = new Map();
  for (const {counts} of entries) for (const term of counts.keys()) idfs.set(term, (idfs.get(term) || 0) + 1);
  for (const [term, count] of idfs) idfs.set(term, Math.log((entries.length + 1) / (count + 1)) + 1);
  return {idfs, prototypes: entries.map(({type, counts}) => ({type, vector: unitVector(counts, idfs)}))};
}

const lexicalModel = compileTraining();
const intentLabels = Object.freeze({simple: "consulta simple", generation: "generación", reasoning: "razonamiento"});

function refineWithVectors(instruction, intent) {
  const query = unitVector(termCounts(instruction), lexicalModel.idfs);
  const scores = {simple: 0, generation: 0, reasoning: 0};
  for (const {type, vector} of lexicalModel.prototypes) {
    let cosine = 0;
    for (const [term, weight] of query) cosine += weight * (vector.get(term) || 0);
    scores[type] = Math.min(1, Math.max(scores[type], cosine));
  }
  const [[candidate, similarity], [,runnerUp]] = Object.entries(scores).sort((a,b) => b[1] - a[1]);
  const strongMatch = query.size >= 2 && similarity >= 0.36 && similarity - runnerUp >= 0.12;
  const vectorEvidence = {candidate, similarity, margin: similarity - runnerUp, applied: strongMatch};
  if (!strongMatch) {
    return {...intent, vectorEvidence, reasons: [...intent.reasons, "TF-IDF no encontró coincidencia léxica suficiente para ajustar las reglas."]};
  }
  const scoreAnchor = {simple: 15, generation: 52, reasoning: 84}[candidate];
  // If an explicit analytical or generative instruction is already present, preserve its intent.
  // Vector voting is most useful for indirect requests with a strong, distinctive match.
  const queryType = intent.queryType === "simple" && !inquiry.test(instruction) ? candidate : intent.queryType;
  const weight = queryType !== intent.queryType ? 0.85 : candidate === queryType ? 0.65 : 0.10;
  const score = Math.round((1 - weight) * intent.score + weight * scoreAnchor);
  const evidence = `TF-IDF: similitud coseno ${similarity.toFixed(2)} con ejemplos de ${intentLabels[candidate]}. Diferencia ${(similarity - runnerUp).toFixed(2)} respecto de la siguiente clase.`;
  const signals = queryType === intent.queryType ? intent.reasons : ["Las reglas no identificaron una instrucción explícita. Se emplearon los ejemplos más cercanos."];
  return {queryType, score, vectorEvidence, reasons: [...signals, evidence]};
}

function refineWithSemantic(prompt, initial) {
  const preamble = prompt.split(/(?:\n\s*\n|:\s)/,1)[0];
  const instruction = generate.test(normalize(preamble)) ? preamble : prompt;
  const match = semanticMatch(instruction);
  const isCalculation = Boolean(quantitativeDomain(instruction));
  const agrees = match.candidate === initial.queryType;
  const adequate = match.coverage >= 0.55 && match.recognized >= 2 && match.similarity >= 0.40;
  const applied = adequate && match.margin >= (agrees ? 0.04 : 0.10) && (agrees || !isCalculation);
  const semanticEvidence = {...match, applied};
  if (!applied) {
    const reason = isCalculation && !agrees ? "Se conserva la ruta de cálculo técnico identificada por sus magnitudes." : "La evidencia semántica no supera los requisitos de cobertura, similitud y margen para cambiar la puntuación.";
    return {...initial, semanticEvidence, reasons:[...initial.reasons, reason]};
  }
  const anchor = {simple:16,generation:52,reasoning:85}[match.candidate];
  const score = agrees ? Math.round((initial.score+anchor)/2) : anchor;
  const detail = `Embeddings POTION: mayor afinidad con ${intentLabels[match.candidate]}. Similitud coseno media ${match.similarity.toFixed(2)}, margen ${match.margin.toFixed(2)} y cobertura ${Math.round(100*match.coverage)} %.`;
  const reasons = agrees ? [...initial.reasons,detail] : [detail,"La asignación semántica sustituyó la estimación inicial por reglas."];
  return {queryType:match.candidate,score,reasons,semanticEvidence};
}

export function classify(prompt, strategy = "adaptive", options = {}) {
  const clean = validatePrompt(prompt);
  if (!STRATEGIES.includes(strategy)) throw new RangeError("Estrategia de enrutamiento inválida.");
  const { standardThreshold, premiumThreshold } = getThresholds(options);
  const classifier = options.classifier === "heuristic" ? "rules" : options.classifier ?? "rules";
  if (!["rules", "hybrid", "semantic", "balanced"].includes(classifier)) throw new RangeError("Clasificador inválido.");
  const instruction = normalize(clean);
  const initial = inferIntent(instruction);
  let refined = initial;
  if (classifier === "hybrid") refined = refineWithVectors(getInstruction(instruction), initial);
  if (classifier === "semantic") refined = refineWithSemantic(clean, initial);
  if (classifier === "balanced") refined = calibratedRoute(clean);
  const { score, queryType, reasons } = refined;
  const suggested = score >= premiumThreshold ? "premium" : score >= standardThreshold ? "standard" : "economy";
  const tier = strategy === "adaptive" ? suggested : strategy;
  reasons.push(strategy === "adaptive"
    ? `Puntaje ${score}/100. Intermedio desde ${standardThreshold} y premium desde ${premiumThreshold}.`
    : `La estrategia fija dirige la consulta al nivel ${TIERS[tier].label.toLowerCase()}.`);
  return { tier, model: TIERS[tier].name, queryType, score, reasons, strategy, classifier, ...(refined.vectorEvidence && {vectorEvidence: refined.vectorEvidence}), ...(refined.semanticEvidence && {semanticEvidence:refined.semanticEvidence}), ...(refined.balancedEvidence && {balancedEvidence:refined.balancedEvidence}) };
}

export function estimateTokens(text) {
  if (!text) return 0;
  // Consistent approximation for a demonstration. Provider billing uses its tokenizer.
  return Math.ceil([...text].length / 4);
}

export function makeEstimate(tier, inputTokens, outputTokens) {
  if (!Object.hasOwn(TIERS, tier)) throw new RangeError("Nivel de modelo inválido.");
  if (![inputTokens, outputTokens].every((n) => Number.isSafeInteger(n) && n >= 0)) throw new RangeError("El conteo de tokens debe ser un entero no negativo.");
  const calculate = ({inputRate, outputRate}) => (inputTokens * inputRate + outputTokens * outputRate) / 1000000;
  const costUsd = calculate(TIERS[tier]);
  const baselineUsd = calculate(TIERS.premium);
  const savingsUsd = baselineUsd - costUsd;
  return { costUsd, baselineUsd, savingsUsd, savingsPct: baselineUsd ? 100 * savingsUsd / baselineUsd : 0 };
}

const glossary = [
  [/\blatencia\b/, "La latencia es el tiempo que tarda un dato en viajar desde el origen hasta el destino. Se expresa en milisegundos. En una llamada, una latencia alta puede producir un silencio perceptible antes de escuchar la respuesta. Ping mide el tiempo de ida y vuelta (RTT)."],
  [/\bjitter\b/, "El jitter es la variación del retardo entre paquetes. En voz o videollamadas, un jitter elevado puede producir cortes aunque la latencia promedio parezca aceptable."],
  [/\b(?:ancho de banda|bandwidth)\b/, "En una red de datos, el ancho de banda suele referirse a la capacidad de un enlace, expresada en bits por segundo. El caudal que obtiene una aplicación depende también de las cabeceras, la congestión y las retransmisiones."],
  [/\b(?:throughput|caudal)\b/, "El throughput es la cantidad de datos transferidos por unidad de tiempo. Medirlo en el extremo receptor durante un intervalo permite contrastar el rendimiento observado con la capacidad nominal."],
  [/\bdns\b/, "El sistema de nombres de dominio (DNS) traduce nombres como ejemplo.com en datos que usan las aplicaciones, por ejemplo una dirección IP. Al abrir una página, el equipo consulta un resolvedor DNS, que puede responder desde su caché."],
  [/\bvlan\b/, "Una VLAN es una red local virtual. Permite separar dominios de difusión en una misma infraestructura de switches. Para intercambiar tráfico entre VLAN se requiere enrutamiento."],
  [/\b(?:fibra optica|fiber optics)\b/, "La fibra óptica es un medio de transmisión que guía luz por un filamento de vidrio o plástico. En telecomunicaciones se utiliza para transportar datos a alta capacidad y a largas distancias."],
  [/\bbgp\b/, "BGP es un protocolo de enrutamiento que permite intercambiar información de alcance entre sistemas autónomos y aplicar políticas para elegir rutas."],
  [/\bmpls\b/, "MPLS reenvía paquetes usando etiquetas entre los nodos de una red. El operador puede asociar esas etiquetas con rutas y servicios, como redes privadas virtuales."],
  [/\brsrp\b/, "RSRP es la potencia recibida de una señal de referencia en una red móvil. Suele expresarse en dBm. Ayuda a caracterizar la cobertura y debe interpretarse junto con indicadores de calidad e interferencia."],
  [/\b(?:4g|lte)\b/, "LTE es una tecnología de acceso móvil de la familia 4G. Transporta datos por radio entre el equipo de usuario y la estación base y usa una red de núcleo basada en paquetes."],
  [/\bqos\b/, "La calidad de servicio (QoS) agrupa mecanismos para clasificar y tratar tráfico según sus requisitos. Por ejemplo, una cola prioritaria puede reducir el retardo de la voz durante una congestión."],
  [/\b(?:tcp|tcp\/ip)\b/, "TCP entrega a las aplicaciones un flujo de bytes ordenado y fiable. IP se encarga de direccionar y transportar los paquetes entre redes. Juntos sustentan numerosos servicios de Internet."],
  [/\b(?:direccion ip|direcciones ip)\b/, "Una dirección IP identifica lógicamente una interfaz en una red que usa el protocolo IP. Los routers usan la dirección de destino y su tabla de rutas para decidir el siguiente salto."],
  [/\b(?:radioenlace|radio enlace)\b/, "Un radioenlace transmite información mediante ondas de radio entre estaciones. En enlaces terrestres punto a punto, el diseño considera distancia, frecuencia, despeje y margen de desvanecimiento."],
  [/\bperdida de paquetes\b/, "La pérdida de paquetes es la proporción de paquetes enviados que no llegan al destino durante un intervalo. Se expresa como porcentaje y puede deberse, entre otras causas, a congestión o degradación del enlace."],
];

function demoAnswer(prompt, queryType) {
  const normalized = normalize(prompt);
  const numerical = solveQuantitative(quantitativeDomain(prompt), prompt);
  if (numerical) return numerical;
  if (queryType === "simple") {
    const terms = glossary.filter(([pattern]) => pattern.test(normalized));
    if (terms.length === 1 && (inquiry.test(normalized) || normalized.trim().split(/\s+/).length <= 3)) return { answer: terms[0][1], answerKind: "reference" };
    if (terms.length > 1 && /\b(define|que (?:son|significan)|explica)\b/.test(normalized)) return { answer: terms.slice(0, 3).map(([, answer]) => answer).join("\n\n"), answerKind: "reference" };
  }
  if (queryType === "generation" && /\bmantenimiento\b/.test(normalized) && /\b(aviso|comunicado|correo|mensaje|anuncio|notifica\w*)\b/.test(normalized)) {
    return { answer: "Asunto: Mantenimiento programado de la red\n\nEstimados usuarios:\nEl [fecha], entre las [hora de inicio] y las [hora de término], realizaremos trabajos de mantenimiento en [servicio o sede]. Durante ese intervalo podrían presentarse interrupciones.\n\nAl finalizar, confirmaremos el restablecimiento por [canal]. Para reportar incidencias, contacten a [mesa de ayuda].\n\nEquipo de operaciones de red", answerKind: "template" };
  }
  if (queryType === "reasoning" && /\bfibra\b/.test(normalized) && /\b(radioenlace|radio enlace|microondas)\b/.test(normalized)) {
    return { answer: "La fibra ofrece alta capacidad y margen de crecimiento. Su viabilidad depende del tendido, los permisos, las servidumbres y el plazo de obra. Un radioenlace puede acortar el despliegue si existen emplazamientos adecuados, línea de vista y despeje de Fresnel.\n\nPara decidir entre ambas alternativas, compara la capacidad requerida, el costo total durante la vida útil, el tiempo de instalación y la disponibilidad objetivo. Si la obra civil domina el costo y el trayecto radioeléctrico es viable, evalúa el radioenlace. Si ya existe infraestructura de fibra y se prevé más tráfico, prioriza la fibra. La decisión final requiere datos de campo.", answerKind: "reference" };
  }
  // Produce a literal excerpt only when the user actually supplies a passage.
  const passage = prompt.match(/(?:[:：]|\n)\s*([\s\S]+)$/)?.[1]?.trim();
  if (queryType === "generation" && passage && passage.length > 60 && /\b(resum(?:e|ir|a)|resumen|sintetiza|summari[sz]e)\b/.test(normalized.split(/[:：\n]/, 1)[0])) {
    const sentences = passage.match(/[^.!?\n]+(?:[.!?]+|$)/g) || [passage];
    const excerpt = sentences.slice(0, 2).map((s) => s.trim()).join(" ");
    return { answer: excerpt.length > 650 ? excerpt.slice(0, 649).trimEnd() + "…" : excerpt, answerKind: "extract" };
  }
  return { answer: "La demostración clasificó la consulta y seleccionó un modelo. Este texto no tiene una respuesta de muestra preparada. La inferencia con un proveedor conectado permite obtener una respuesta específica.", answerKind: "routing-only" };
}

export function runDemo(prompt, strategy = "adaptive", options = {}) {
  const start = performance.now();
  const route = classify(prompt, strategy, options);
  const clean = prompt.trim();
  const response = demoAnswer(clean, route.queryType);
  const {answer, answerKind} = response;
  const inputTokens = estimateTokens(clean);
  // The informative notice is UI copy, not hypothetical inference output.
  const outputTokens = answerKind === "routing-only" ? 0 : estimateTokens(answer);
  return {
    ...route, mode: "demo", ...response, inputTokens, outputTokens, billedUsd: 0, costBasis: "counterfactual",
    ...makeEstimate(route.tier, inputTokens, outputTokens),
    latencyMs: Math.max(0, performance.now() - start), tokenSource: "estimated",
  };
}
