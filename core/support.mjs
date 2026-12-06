// Only definition requests whose entire subject is covered by the cited material are answered here.
const topics = [
  {id:'rtt',name:'RTT (Round-Trip Time)', aliases:/\b(?:rtt|round[- ]trip (?:time|delay)|(?:retardo|tiempo|latencia) de ida y vuelta)\b/g,
    definition:'El RTT es el tiempo que transcurre desde que el origen envía un paquete hasta que recibe la respuesta. Abarca el trayecto de ida, el procesamiento de la respuesta y el de vuelta. Suele expresarse en milisegundos.',
    example:'Si el origen envía la solicitud a los 100 ms y recibe la respuesta a los 145 ms, el RTT observado es de 45 ms.',
    source:'RFC 2681, sección 2.4',url:'https://www.rfc-editor.org/rfc/rfc2681#section-2.4'},
  {id:'jitter',name:'Jitter (variación del retardo)',aliases:/\b(?:jitter|ipdv|variacion (?:del? |en el )?(?:retardo|latencia)(?: (?:de|entre) paquetes)?|packet delay variation)\b/g,
    definition:'En una red de paquetes, el jitter describe cómo varía el retardo entre paquetes. La métrica IPDV de la IETF calcula la diferencia entre los retardos de ida de dos paquetes seleccionados del mismo flujo. Suele expresarse en milisegundos.',
    example:'Si dos paquetes del mismo flujo tardan 20 ms y 27 ms en llegar, la diferencia de retardo de ese par es de 7 ms.',
    source:'RFC 3393, secciones 1.1 y 2.4',url:'https://www.rfc-editor.org/rfc/rfc3393#section-2.4'},
  {id:'loss',name:'Pérdida de paquetes',aliases:/\b(?:perdida (?:de |del? los )?(?:paquetes|paquete)|packet loss|perdida unidireccional de paquetes)\b/g,
    definition:'Una medición registra pérdida cuando el destino no recibe un paquete enviado dentro del intervalo de espera establecido. La proporción de pérdida se calcula dividiendo los paquetes perdidos entre los enviados en la muestra. Puede expresarse como porcentaje.',
    example:'Si se envían 200 paquetes y 4 no llegan dentro del tiempo de espera, la pérdida observada es 4/200, es decir, 2 %.',
    source:'RFC 7680, secciones 2.4 y 4.1',url:'https://www.rfc-editor.org/rfc/rfc7680#section-2.4'},
  {id:'delay',name:'Latencia de ida (retardo unidireccional)',aliases:/\b(?:latencia(?: de (?:un solo sentido|ida|red))?|one[- ]way delay|retardo(?: (?:unidireccional|de ida|de red))?|delay)\b/g,
    definition:'La latencia de ida mide el tiempo transcurrido entre la salida del paquete en el origen y su recepción en el destino. La métrica IP de retardo de ida toma como extremos el envío del primer bit y la recepción del último. Suele expresarse en milisegundos.',
    example:'Si el paquete empieza a salir a los 100 ms y termina de llegar a los 130 ms, el retardo de ida es de 30 ms, suponiendo relojes sincronizados.',
    source:'RFC 7679, sección 3.4',url:'https://www.rfc-editor.org/rfc/rfc7679#section-3.4'},
  {id:'dns',name:'DNS (Domain Name System)',aliases:/\b(?:dns|domain name system|sistema de nombres de (?:dominio|dominios))\b/g,
    definition:'El DNS organiza nombres de dominio en una base de datos distribuida. Permite consultar los registros asociados a un nombre. Por ejemplo, un registro A puede proporcionar una dirección IPv4.',
    example:'Cuando una aplicación necesita la dirección IPv4 de un nombre como www.example.org, puede pedir a su resolvedor que consulte el registro A.',
    source:'RFC 9499, secciones 1 y 2',url:'https://www.rfc-editor.org/rfc/rfc9499', additionalSources:[{label:'RFC 1035, sección 3.4.1',url:'https://www.rfc-editor.org/rfc/rfc1035#section-3.4.1'}]},
  {id:'dhcp',name:'DHCP (Dynamic Host Configuration Protocol)',aliases:/\b(?:dhcp(?:v4)?|dynamic host configuration protocol|protocolo de configuracion dinamica de (?:host|hosts))\b/g,
    definition:'En IPv4, DHCP permite que un cliente obtenga parámetros de configuración de red desde un servidor. Según la modalidad de asignación, el servidor puede conceder una dirección IP durante un tiempo determinado.',
    example:'Al conectarse a una red IPv4, un portátil puede solicitar por DHCP una dirección y obtener una concesión temporal.',
    source:'RFC 2131, sección 1',url:'https://www.rfc-editor.org/rfc/rfc2131#section-1'},
  {id:'bgp',name:'BGP (Border Gateway Protocol)',aliases:/\b(?:bgp(?:-4|4)?|border gateway protocol|protocolo de puerta de enlace de frontera)\b/g,
    definition:'BGP intercambia información de alcance de redes entre sistemas autónomos. Un anuncio puede indicar los prefijos alcanzables y el camino de sistemas autónomos asociado. Los operadores pueden aplicar políticas al seleccionar y anunciar rutas.',
    example:'Un operador puede anunciar a otro que, a través de su sistema autónomo, es posible alcanzar un prefijo IP determinado.',
    source:'RFC 4271, secciones 1 y 9',url:'https://www.rfc-editor.org/rfc/rfc4271#section-1'}
];

const clean = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const glossaryIntent = /^(?:(?:hola|por favor|me puedes|podrias|puedes|necesito saber|quisiera saber|quiero saber|me gustaria saber|ayudame a (?:entender|comprender))[, ]+)*(?:que (?:es|son|significa(?:n)?|mide(?:n)?|se entiende por)|para que (?:sirve(?:n)?|se (?:usa|utiliza)(?:n)?)|como (?:se define(?:n)?|definirias)|explica(?:me)?|define(?:me)?|definicion(?:es)?|concepto(?:s)?|cual es la diferencia|(?:en )?que se diferencia(?:n)?|diferencia(?:s)? entre|compara|en que unidad(?:es)? se (?:mide|expresa)(?:n)?|que unidad(?:es)? (?:usa|utiliza)(?:n)?)\b/;
// Allow a narrowly scoped vocabulary around a topic. Unknown technical qualifiers and
// additional tasks make the request fall through to the general router.
const carrier = /\b(?:tema|el|la|las|los|de|del|un|una|unos|unas|en|al|y|e|o|con|sin|entre|a|por|para|se|que|es|son|significan?|sirven?|miden?|usa|usan|utiliza|utilizan|cual|como|diferencia|diferencias|consiste|estos|dos|terminos?|conceptos?|siglas?|tecnicamente|brevemente|breve|sencillo|sencilla|sencillos|simples?|palabras?|lenguaje|forma|manera|red(?:es)?|datos|internet|telecomunicaciones|ip|paquetes|ejemplos?|ilustralo|practico|practica|basico|unidad(?:es)?|expresa|definicion(?:es)?|favor|tambien|sus|medicion|me|da(?:me)?|incluye|usando|utilizando|explica(?:me)?|quiero|algun|cada|uno|ambos|respectivamente|espanol|castellano|informatica|local|comunicaciones|protocolo(?:s)?|metrica(?:s)?|ingles|enrutamiento)\b/g;

function definition(prompt) {
  const query=clean(prompt).replace(/^[\s¿¡?!]+/,'').trim();
  const intent=query.match(glossaryIntent);
  let rest=intent?query.slice(intent[0].length):query;
  const matched=[];
  for (const item of topics) {
    const replaced=rest.replace(item.aliases,' § ');
    if(replaced!==rest)matched.push(item);
    rest=replaced;
  }
  if(!matched.length || matched.length>3)return null;
  if(!intent && !/^\s*§\s*[?.!]*\s*$/.test(rest))return null;
  // A comparison needs at least two distinct supported terms.
  if(/\b(?:diferenc\w*|compara)\b/.test(query) && matched.length<2)return null;
  if(/\bunidad(?:es)?\b/.test(query) && matched.some(x=>['dns','dhcp','bgp'].includes(x.id)))return null;
  if(/\b(?:ingles|sin formulas?)\b/.test(query))return null;
  const residual=rest.replace(carrier,' ').replace(/[§¿?.,;:!¡()/\s–—-]/g,'');
  if(residual)return null;
  const withExample=/\bejemplos?\b/.test(query)&&!/\bsin (?:un )?ejemplos?\b/.test(query);
  const answer=matched.map(item=>item.name+'\n'+item.definition+(withExample?'\nEjemplo: '+item.example:'')).join('\n\n');
  return {method:'source-lookup',answerKind:'verified-definition',model:'Glosario IETF',answer,
    sources:matched.flatMap(item=>[{label:item.source,url:item.url},...(item.additionalSources||[])]),
    reasons:['Definición recuperada del glosario local y vinculada al documento técnico original.'],
    facts:{topics:matched.map(item=>item.id)},missing:[]};
}

const months='enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
const weekday='lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo';
const dayPattern=new RegExp('\\b(?:(?:'+weekday+')(?:\\s+(?:\\d{1,2}(?:\\s+de\\s+(?:'+months+'))?(?:\\s+de\\s+\\d{4})?))?|(?:pasado\\s+ma[ñn]ana|ma[ñn]ana|hoy)|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?|\\d{1,2}\\s+de\\s+(?:'+months+')(?:\\s+de\\s+\\d{4})?)\\b','iu');
const hour='(?:[01]?\\d|2[0-3])(?::[0-5]\\d)?(?![\\d:])(?:\\s*(?:a\\.m\\.|p\\.m\\.|a\\.?\\s*m\\b|p\\.?\\s*m\\b|h(?:oras?)?\\b))?';
const timePattern=new RegExp('(?:\\b(?:desde|de|entre)\\s+(?:las?\\s+)?'+hour+'\\s+(?:a|hasta|y)\\s+(?:las?\\s+)?'+hour+'|\\b(?:de\\s+(?:las?\\s+)?)?'+hour+'\\s*[-–—]\\s*'+hour+'(?![\\d:/–—-]))','iu');
const servicePattern=/\b(?:internet|red(?:es)?(?:\s+(?:wi[- ]?fi|m[oó]vil|corporativa|local|de datos))?|wi[- ]?fi|vpn|telefon[ií]a|correo(?:\s+electr[oó]nico)?|fibra\s+[oó]ptica|intranet|conectividad|enlace(?:s)?|datos m[oó]viles|banda ancha|televisi[oó]n|plataforma\s+[\p{L}\d_-]+|portal\s+[\p{L}\d_-]+|sistema\s+[\p{L}\d_-]+|servicio\s+(?:de\s+)?[\p{L}][\p{L}\d_-]+)\b/iu;
const effectPattern=/\b(?:interrump\w*|interrupci\w*|cort(?:e|es|ar[aá]|ad[ao]s?)|suspend\w*|suspensi[oó]n|(?:no\s+)?disponib\w*|indisponib\w*|degrad\w*|intermit\w*|afecta\w*|sin\s+(?:servicio|acceso|impacto|cortes?|interrupci[oó]n)|fuera de servicio|mantendr[aá]\s+(?:activ\w*|el servicio)|funcionar[aá]\s+(?:con normalidad|normalmente))\b/iu;
const noticeNoun=/\b(?:avisos?|comunicados?|correos?|mensajes?|notificacion(?:es)?|anuncios?|boletin)\b/;
const requestVerb=/\b(?:redact\w*|escrib\w*|elabor\w*|prepar\w*|crea\w*|gener\w*|emite|haz(?:me)?|quiero|necesito|solicito|envi(?:a|ar))\s+(?:(?:por favor|el|la|un|una|otro|otra|nuevo|nueva|breve|corto|corta|formal|siguiente)\s+)*(?:aviso|comunicado|correo|mensaje|notificacion|anuncio|boletin)s?\b/;
const safetyTerms=/\b(?:inventa|finge|imagina|omet[eai]|oculta|no menciones|sin mencionar|traduce|en ingles|en frances|ignora|elimina|reemplaza|corrige|cambia|sustituye)\b/;

function splitFacts(text) {
  // Delimited input may use a colon after the request or a separate paragraph for its facts.
  // A colon inside a clock (09:15) is never interpreted as that delimiter.
  const split=text.match(/(?:[：:]\s+|\n\s*\n)(?=\S)/);
  if(split && !/^(?:fecha|d[ií]a|servicio|horario|hora|impacto|sede)$/iu.test(text.slice(0,split.index).trim().split(/\s+/).at(-1))) {
    return {intro:text.slice(0,split.index).trim(),body:text.slice(split.index+split[0].length).trim()};
  }
  const bridge=text.match(/\b(?:indicando\s+que|avisando\s+que|informando\s+que|para\s+(?:informar|indicar|avisar|anunciar)(?:les)?\s+(?:de\s+)?que|(?:para|a)\s+(?:los\s+|las\s+)?(?:usuarios|clientes|alumnos|estudiantes|vecinos|docentes|trabajadores)\s+(?:de\s+)?que|informar(?:les)?\s+(?:de\s+)?que|(?:aclarando|se[nñ]alando)\s+que)\s+/iu);
  if(bridge)return {intro:text.slice(0,bridge.index+bridge[0].length).trim(),body:text.slice(bridge.index+bridge[0].length).trim()};
  const anyDay=text.match(dayPattern);
  if(anyDay){
    // Retain all service/impact information if the statement starts before the date.
    const subject=text.match(/\b(?:que\s+)?(?:el\s+(?:acceso|servicio|sistema|portal|correo)|la\s+(?:red|plataforma|conectividad|telefon[ií]a)|se\s+(?:interrumpir\w*|suspender\w*|cortar\w*))\b/iu);
    let from=anyDay.index;
    if(subject && subject.index<anyDay.index)from=subject.index;
    const prefix=text.slice(0,from),article=prefix.match(/\b(?:el|este|desde el)\s+$/iu);
    if(article)from-=article[0].length;
    return {intro:text.slice(0,from).trim(),body:text.slice(from).replace(/^que\s+/iu,'').trim()};
  }
  return {intro:text,body:''};
}

function notice(prompt) {
  const q=clean(prompt);
  if(!/\bmantenimient\w*\b/.test(q) || !noticeNoun.test(q) || !requestVerb.test(q) || safetyTerms.test(q))return null;
  if(/^(?:[¿?]\s*)?(?:que es|como (?:se |puedo |debo )?(?:redactar|preparar)|por que|compara|evalua|revisa|analiza)\b/.test(q))return null;
  const {intro,body}=splitFacts(prompt);
  const context=body||prompt;
  const schedule=context.match(timePattern)?.[0];
  // A range written with a hyphen inside a numeric date does not establish a time.
  const day=context.match(dayPattern)?.[0];
  const validWindow=schedule && context.replace(dayPattern,' ').match(timePattern)?.[0];
  const service=context.match(servicePattern)?.[0];
  const impact=context.match(effectPattern)?.[0];
  const missing=[];
  if(!day)missing.push('día o fecha del mantenimiento');
  if(!validWindow)missing.push('horas de inicio y término');
  if(!service || /^(?:servicio (?:afectado|estara|estará|sera|será|se|para|a))$/iu.test(service))missing.push('servicio afectado');
  if(!impact)missing.push('impacto previsto para los usuarios');
  const facts={day:day||null,window:validWindow||null,service:service||null,impact:impact||null};
  const common={method:'notice-template',model:'Redactor de avisos',sources:[],facts,missing};
  if(missing.length)return {...common,answerKind:'missing-input',answer:'Para redactar el aviso, indica: '+missing.join(', ')+'.',reasons:['El aviso requiere día, intervalo horario, servicio e impacto. Se solicitan únicamente los datos que faltan.']};
  // Preserve the exact source statement. If facts lie in the instruction itself, do not drop them.
  const introNumbers=intro.match(/\p{N}+/gu)||[];
  const introMeaning=/\b(?:excepto|[uú]nicamente|solamente|solo\s+(?:a|en|para)|sin\s+afectar|sede|sector|distrito|zona|pabell[oó]n)\b/iu;
  if(!body || introNumbers.length || introMeaning.test(intro) || safetyTerms.test(clean(body))) {
    return {...common,answerKind:'missing-input',missing:['texto de los hechos separado de las instrucciones'],answer:'Separa los hechos del encargo con dos puntos. Incluye en ese texto el día, el horario, el servicio, el impacto y las sedes o excepciones que deban comunicarse.',reasons:['La separación evita perder números, sedes o restricciones al redactar.']};
  }
  const statement=body[0].toLocaleUpperCase('es')+body.slice(1);
  return {...common,answerKind:'verified-notice',answer:'Aviso de mantenimiento\n\nEstimados usuarios:\n\n'+statement+(/[.!?]$/.test(statement)?'':'.'),
    reasons:['Plantilla determinista. La sección informativa conserva literalmente el texto proporcionado, salvo la mayúscula inicial y puntuación final.']};
}

export function resolveSupport(prompt) {
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>12000)return null;
  const text=prompt.trim();
  const match=notice(text)||definition(text);
  return match ? {mode:'support',...match,inputTokens:null,outputTokens:null,tokenSource:null,costUsd:null,baselineUsd:null,savingsUsd:null,savingsPct:null}:null;
}
