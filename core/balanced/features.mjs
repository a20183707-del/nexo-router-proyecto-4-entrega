import { embedSemanticText,semanticMatch } from "../semantic/router.mjs";

const flat = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

// Feature families identify requested operations across domains. Individual subjects and
// named entities carry no explicit features. Source material is masked before matching.
const families = [
  ["factual","Pide un dato o una definición", /\b(?:que (?:es|son|significa|mide|indica)|defin\w*|signific\w*|sigla|abreviat\w*|denomin\w*|en que unidad\w*|para que sirve|quien|cuando (?:fue|es)|what is|what does|meaning)\b/],
  ["extract","Pide localizar un dato explícito", /\b(?:identifica|extrae|extraer|copia|transcribe|lee|selecciona|senala|indica|menciona|dime|devuelve|ultimo|primero|cu[aá]l|que (?:fecha|hora|unidad|color|nombre|valor)|segun|aparece|figura|etiqueta|catalogo|literal|campo)\b/],
  ["factConstraint","Delimita una respuesta puntual", /\b(?:solo|solamente|unicamente|una (?:palabra|cifra|linea)|sin (?:explicar|argumentar)|exact[oa]|en el texto|segun (?:la|el)|cual (?:fue|es|era)|del? (?:registro|rotulo)|de (?:inicio|cierre))\b/],
  ["creative","Solicita producir contenido original", /\b(?:redact\w*|escrib\w*|invent\w*|crea(?:r|me|cion)?|gener(?:a|ar|ame|acion)|compon\w*|cuent\w*|poe[ms]\w*|dialog\w*|guion\w*|ficcion|historia|draft|compose|write|create)\b/],
  ["artifact","Especifica formato o audiencia de un entregable", /\b(?:invitacion|correo|mensaje|aviso|anuncio|nota|boletin|minuta|acta|carta|resena|oracion|parrafo|titulos?|asuntos?|v[ií]netas?|renglones?|columnas?|plantilla|eslogan|descripciones?|saludo|acuse|tabla|folleto|publico|audiencia|tono|catalogo|circular|manual|infografia)\b/],
  ["transform","Solicita transformar texto o datos", /\b(?:resume|resumir|resuma|resumen|sintetiz\w*|reescri\w*|reformul\w*|traduc\w*|reorden\w*|ordena\w*|convier\w*|conviert\w*|transform\w*|sustituy\w*|adapt\w*|pasa|pasar|arm[ae]|clasifica|agrupa\w*|reestructur\w*|simplifi\w*|singular|plural|corrige|corregir|reemplaz\w*|rewrite|translate|summari[sz]e)\b/],
  ["diagnostic","Requiere explicar una causa o distinguir hipótesis", /\b(?:diagnos\w*|hipotesis|causa\w*|descartar\w*|disting\w*|diferenc\w*|separar\w*|discrimin\w*|explicaciones? alternativas?|por que (?:cambi\w*|sub\w*|baj\w*|falla\w*)|atribu\w*|confundir\w*|cuello de botella|efectos?|factores?|correlacion|causalidad|evidencia\w*|hipotes\w*|diagnose|troubleshoot)\b/],
  ["decision","Pide una elección o justificación", /\b(?:compar\w*|contrast\w*|justific\w*|sustent\w*|recomiend\w*|recomend\w*|eleg\w*|elig\w*|escog\w*|decid\w*|decision\w*|evalua\w*|prioriz\w*|optimi\w*|conviene|viab\w*|criterio\w*|fundament\w*|argument\w*|balance\w*|compare|assess|justify|recommend)\b/],
  ["uncertainty","Requiere identificar incertidumbre o validar supuestos", /\b(?:supuest\w*|incertidumbre|falt\w* (?:datos?|informacion|evidencia)|(?:dato|informacion|evidencia)\w* (?:adicional|falt\w*|neces\w*)|pedirias|permitirian|comprobar\w*|verific\w*|comprob\w*|estimari\w*|escenario\w*|bajo que condicion\w*|demuestr\w*)\b/],
  ["constraint","Relaciona restricciones, alternativas o dependencias", /\b(?:restric\w*|limitad\w*|(?:dos|tres|varias?) (?:opcion\w*|ofertas?|alternativas?|propuesta\w*|planes|posibilidades|proveedor\w*|solucion\w*)|compet\w*|aunque|sin asumir|si (?:la|el|se|una|un|nadie)|mientras|pero|depende|a la vez|simultan\w*|en paralelo|a diferencia|en cambio|frente a|a costa|versus|alternativ\w*|contraejemplo\w*)\b/],
  ["quantitative","Pide calcular, dimensionar o verificar capacidad", /\b(?:calcul\w*|cuantific\w*|estimar\w*|estima|dimension\w*|cuantos? (?:minutos|segundos|horas|dias)|cuanto (?:tarda|demora)|deficit|alcanza|insuficiente|factible\w*|margen|suficiente|demanda|capacidad necesaria|excede|umbral|cuello de botella)\b/],
  ["synthesis","Combina análisis con una acción posterior", /\b(?:plante\w*|propon\w*|disen\w*|modela\w*|simul\w*|prioriz\w*|implement\w*|establece|deduc\w*|infiere|razon\w*|estrategia|planific\w*|sopesa|valor\w*)\b/],
];

function intentText(prompt) {
  let src = flat(prompt).replace(/«[^»]*»|“[^”]*”|"[^"]*"|`[^`]*`/g, " ");
  // Remove prohibited deliverables up to a clause boundary, retaining an affirmative request.
  src=src.replace(/\b(?:no|sin)\s+(?:me\s+)?(?:redact\w*|escrib\w*|analiz\w*|investig\w*|expli\w*|justifi\w*|compar\w*|calcul\w*|recom\w*|tradu\w*|evalu\w*|resum\w*)\b[^.!?;,:¿\n]{0,68}/g," ");
  const head = src.split(/[:：]\s|\n\s*\n/,1)[0];
  // Leave a trailing independent question intact in a catalogue or extraction prompt.
  if (head.length<src.length && !/[¿?]/.test(src.slice(head.length)) && (families[3][2].test(head)||families[5][2].test(head))) return head;
  return src;
}

export function balancedFeatures(prompt) {
  const masked=intentText(prompt);
  const evidence=semanticMatch(masked);
  const {vector}=embedSemanticText(masked);
  const flags=families.map(([, ,pattern])=>Number(pattern.test(masked)));
  const digits=masked.match(/\b\d+(?:[,.]\d+)?\b/g)?.length||0;
  const clauses=masked.split(/[.;?!¿\n]+/).filter(c=>c.trim()).length;
  const words=masked.match(/\p{L}+/gu)?.length||0;
  const questions=(masked.match(/\?/g)||[]).length;
  const analysis=flags.slice(6).reduce((a,b)=>a+b,0);
  const deliverable=flags[3]+flags[4]+flags[5];
  const sourceQuoted=/(?:[«“"`])/.test(prompt);
  const values=[
    ...Array.from(vector,n=>3*n),
    ...["simple","generation","reasoning"].map(key=>2*evidence.scores[key]),
    ...flags, Math.min(1,words/32), Math.min(1,digits/3), Math.max(0,Math.min(1,(clauses-1)/3)),
    Math.min(1,questions/2),Math.min(1,analysis/3),Math.min(1,deliverable/2),
    Number(flags[0] && !analysis),Number(flags[1] && sourceQuoted && !analysis),Number(flags[4] && flags[5]),
    Number(analysis>=2),Number(analysis>=1 && digits>=2),Number(sourceQuoted),Number(words===0),
  ];
  const signals=families.filter((_,i)=>flags[i]).map(f=>f[1]);
  return {values,signals,semanticEvidence:evidence};
}
