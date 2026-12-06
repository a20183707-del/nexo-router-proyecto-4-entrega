// Exact rational arithmetic. Recognise the entire prompt before evaluating any operation.
const inputNumber = /(?:\d+(?:[.,]\d+)?|[.,]\d+)/y;
const instructions = /^(?:(?:escribe|indica|dame|devuelve|responde con)\s+(?:(?:solo|solamente|unicamente)\s+)?(?:el\s+)?resultado(?:\s+en\s+(?:cifras|numeros))?(?:\s+de)?|(?:cuanto\s+(?:es|son|da)|cual\s+es\s+(?:el\s+)?resultado\s+de|calcula(?:r)?|resuelve)(?:\s+la\s+(?:operacion|expresion))?)\s*(?::\s*|\s+)/;
const operators = { 'mas': '+', 'menos':'-', 'multiplicado por':'*', 'por':'*', 'dividido entre':'/', 'dividido por':'/', 'entre':'/' };
const cutoff = 10n ** 30n;

function reduce(numerator, denominator) {
  if (denominator === 0n) return {errorCode:'DIVISION_BY_ZERO'};
  if (denominator < 0n) { numerator = -numerator; denominator = -denominator; }
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  const n = numerator / a, d = denominator / a;
  return n <= -cutoff || n >= cutoff || d >= cutoff ? {errorCode:'LIMIT_EXCEEDED'} : {n, d};
}

function numberValue(token) {
  const [integer, fraction=''] = token.split('.');
  return reduce(BigInt(integer + fraction), 10n ** BigInt(fraction.length));
}

function printValue({n, d}) {
  if (d === 1n) return String(n);
  let denominator = d;
  for (let places = 1; places <= 18; places++) {
    if (denominator % 2n === 0n) denominator /= 2n;
    if (denominator % 5n === 0n) denominator /= 5n;
    if (denominator !== 1n) continue;
    const absolute = n < 0n ? -n : n;
    const digits = String(absolute * 10n ** BigInt(places) / d).padStart(places + 1,'0');
    return (n < 0n ? '-' : '') + digits.slice(0,-places) + '.' + digits.slice(-places);
  }
  return `${n}/${d}`;
}

// A single separator followed by three digits in 1..999.xxx could indicate grouping.
function ambiguousGrouping(token) {
  return /^[1-9]\d{0,2}[.,]\d{3}$/.test(token);
}

function tokenize(text) {
  const tokens = [];
  let hasOversizeNumber = false;
  for (let at = 0; at < text.length;) {
    const char = text[at];
    if (/\s/.test(char)) { at++; continue; }
    if ('+-*/()'.includes(char)) { tokens.push(char); at++; continue; }
    inputNumber.lastIndex = at;
    const match = inputNumber.exec(text);
    if (!match || ambiguousGrouping(match[0])) return null;
    let number = match[0].replace(',', '.');
    if (number.startsWith('.')) number = '0' + number;
    const [integer, fraction=''] = number.split('.');
    if (integer.length > 12 || fraction.length > 6) hasOversizeNumber = true;
    tokens.push(number);
    at = inputNumber.lastIndex;
  }
  return {tokens, hasOversizeNumber};
}

// Convert the fully recognised grammar to postfix before attempting division or reporting limits.
function parse(tokens) {
  const postfix = [];
  let at = 0, binary = 0;
  function operand() {
    let sign = '';
    if (tokens[at] === '+' || tokens[at] === '-') sign = tokens[at++];
    if (tokens[at] === '(') {
      at++;
      if (!expression(1) || tokens[at++] !== ')') return false;
    } else if (tokens[at] && /^\d/.test(tokens[at])) {
      postfix.push(tokens[at++]);
    } else return false;
    if (sign === '-') postfix.push('neg');
    return true;
  }
  function expression(minimum) {
    if (!operand()) return false;
    while (at < tokens.length) {
      const op = tokens[at];
      const level = op === '+' || op === '-' ? 1 : op === '*' || op === '/' ? 2 : 0;
      if (level < minimum) break;
      at++; binary++;
      if (!expression(level + 1)) return false;
      postfix.push(op);
    }
    return true;
  }
  return expression(1) && at === tokens.length && binary > 0 ? {postfix,binary} : null;
}

function compute(postfix) {
  const stack = [];
  for (const token of postfix) {
    if (token === 'neg') { const value = stack.pop(); stack.push({...value,n:-value.n}); continue; }
    if (/^\d/.test(token)) { stack.push(numberValue(token)); continue; }
    const b = stack.pop(), a = stack.pop();
    let value;
    if (token === '+') value = reduce(a.n*b.d + b.n*a.d, a.d*b.d);
    if (token === '-') value = reduce(a.n*b.d - b.n*a.d, a.d*b.d);
    if (token === '*') value = reduce(a.n*b.n, a.d*b.d);
    if (token === '/') value = reduce(a.n*b.d, a.d*b.n);
    if (value.errorCode) return value;
    stack.push(value);
  }
  return stack[0];
}

function display(tokens) {
  return tokens.join(' ').replace(/(^|\( |[*/+-] )([+-]) (?=[\d(])/g,'$1$2').replace(/\( /g,'(').replace(/ \)/g,')');
}

function fold(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[−]/g,'-').replace(/×/g,'*').replace(/÷/g,'/').trim();
}

export function resolveArithmetic(prompt) {
  if (typeof prompt !== 'string' || prompt.length > 320) return null;
  let text = fold(prompt).replace(/^¿\s*/, '').replace(/[?.!]$/, '').trim().replace(/\s*=$/,'').trim();
  const cue = instructions.exec(text);
  if (cue) text = text.slice(cue[0].length);
  // A complete calendar date or an unlabelled compact day/month or hour range is ambiguous.
  if (/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(text) || /^\d{4}\s*[-/]\s*\d{1,2}\s*[-/]\s*\d{1,2}$/.test(text)) return null;
  if (!cue && /^(?:[01]?\d|2[0-3])[.:][0-5]\d\s*-\s*(?:[01]?\d|2[0-3])[.:][0-5]\d$/.test(text)) return null;
  const pair = /^(\d{1,2})([-/])(\d{1,2})$/.exec(text);
  if (!cue && pair && +pair[1] >= 1 && +pair[1] <= 31 && +pair[3] >= 1 && +pair[3] <= (pair[2] === '/' ? 12 : 31)) return null;
  text = text.replace(/\b(?:dividido (?:entre|por)|multiplicado por|mas|menos|entre|por)\b/g, word => operators[word]);
  const lex = tokenize(text);
  if (!lex) return null;
  const parsed = parse(lex.tokens);
  if (!parsed) return null;
  const expression = display(lex.tokens);
  const value = lex.hasOversizeNumber || parsed.binary > 16 ? {errorCode:'LIMIT_EXCEEDED'} : compute(parsed.postfix);
  if (value.errorCode) {
    const answer = value.errorCode === 'DIVISION_BY_ZERO' ? 'La división por cero no está definida.' : 'La operación supera los límites de la calculadora local.';
    return {kind:'arithmetic', expression, result:null, answer, errorCode:value.errorCode};
  }
  const result = printValue(value);
  // An extra zero distinguishes a fractional part of three digits from a thousands separator.
  const displayResult = ambiguousGrouping(result.replace(/^-/u, '')) ? result + '0' : result;
  return {kind:'arithmetic', expression, result, answer:`${expression} = ${displayResult}.`};
}

function outputValue(text) {
  const fraction = /^([+-]?\d{1,30})\s*\/\s*([+-]?\d{1,30})$/.exec(text);
  if (fraction) return reduce(BigInt(fraction[1]), BigInt(fraction[2]));
  if (!/^[+-]?(?:\d{1,30}(?:[.,]\d{1,18})?|[.,]\d{1,18})$/.test(text)) return null;
  if (ambiguousGrouping(text.replace(/^[+-]/,''))) return null;
  return numberValue(text.replace(',', '.').replace(/^([+-]?)\./, (_, sign) => sign + '0.'));
}

export function validateArithmeticOutput(calculation, output) {
  const expected = calculation?.kind === 'arithmetic' ? calculation.result : null;
  const unknown = {status:'unverified', expected:expected ?? null, observed:null};
  if (typeof expected !== 'string' || typeof output !== 'string' || output.length > 320) return unknown;
  let text = fold(output).replace(/\.$/, '').trim();
  text = text.replace(/^(?:(?:el\s+)?resultado(?:\s+es\s*:?\s*|\s*:\s*)|respuesta\s*:\s*)/, '');
  if (text.includes('=')) {
    const parts = text.split('=');
    if (parts.length !== 2) return unknown;
    // Require the very same expression when the model also prints its work.
    const lhs = resolveArithmetic('Calcula ' + parts[0].trim());
    if (!lhs || lhs.expression !== calculation.expression) return unknown;
    text = parts[1].trim();
  }
  const value = outputValue(text);
  if (!value || value.errorCode) return unknown;
  const observed = printValue(value);
  return {status:observed === expected ? 'confirmed':'incorrect', expected, observed};
}
