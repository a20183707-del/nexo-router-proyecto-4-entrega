import { POTION_DIMENSIONS, POTION_VOCAB, POTION_PEAK_LOG_MIN, POTION_PEAK_LOG_MAX, POTION_UNIGRAM, POTION_SCALES, POTION_DIRECTIONS } from "./weights.mjs";
import { SEMANTIC_PROTOTYPES } from "./prototypes.mjs";

export const SEMANTIC_MODEL = "minishlab/potion-multilingual-128M · Nexo ES/EN 48d";
const groups = Object.keys(SEMANTIC_PROTOTYPES);
const skip = new Set("a al ante aquel con contra de del el ella ellas ello ellos en entre es esa ese esta este esto ha hay la las le lo los me mi o para pero por se si sin sobre su sus te tu un una unas unos y ya an a and are as at by for from in is it its of on or so the then to with".split(" "));
const octets = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
let dictionary;
let representatives;

function loadWeights() {
  if (dictionary) return dictionary;
  const vocab = POTION_VOCAB.split(" ");
  const id = new Map(vocab.map((piece,index) => [piece,index]));
  const scales = octets(POTION_SCALES);
  const factors = Float32Array.from(scales, code => Math.exp(POTION_PEAK_LOG_MIN + code * (POTION_PEAK_LOG_MAX - POTION_PEAK_LOG_MIN) / 255) / 127);
  dictionary = {id, weights: new Int8Array(octets(POTION_DIRECTIONS).buffer), costs: octets(POTION_UNIGRAM), factors};
  return dictionary;
}

// Find the maximum-likelihood path in the retained unigram vocabulary.
// Multi-character support prevents arbitrary sequences of letters from registering as known words.
function segment(word, model) {
  if (word.length > 64) return [];
  const boundary = "^" + word;
  const costs = Array(boundary.length + 1).fill(Infinity);
  const previous = new Array(costs.length);
  costs[0] = 0;
  for (let start = 0; start < boundary.length; start++) {
    if (!Number.isFinite(costs[start])) continue;
    for (let end = start + 1; end <= Math.min(start + 32,boundary.length); end++) {
      const piece = model.id.get(boundary.slice(start,end));
      if (piece === undefined) continue;
      const newCost = costs[start] + model.costs[piece];
      if (newCost < costs[end]) {
        costs[end] = newCost;
        previous[end] = {from: start, piece};
      }
    }
  }
  if (!Number.isFinite(costs[boundary.length])) return [];
  let meaningfulCharacters = 0;
  const ids = [];
  for (let end = boundary.length; end > 0;) {
    const {from, piece} = previous[end];
    const size = end - Math.max(1,from);
    if (size >= 2) meaningfulCharacters += size;
    ids.push(piece);
    end = from;
  }
  return meaningfulCharacters >= word.length * 0.65 ? ids : [];
}

export function embedSemanticText(text) {
  const model = loadWeights();
  const words = (text.normalize("NFKC").toLowerCase().match(/\p{L}+/gu) || []).filter(word => !skip.has(word));
  const considered = words.slice(0,96);
  const vector = new Float32Array(POTION_DIMENSIONS);
  let recognized = 0;
  for (const word of considered) {
    const ids = segment(word,model);
    if (!ids.length) continue;
    recognized++;
    for (const id of ids) {
      const scale = model.factors[id] / ids.length;
      const offset = id * POTION_DIMENSIONS;
      for (let k = 0; k < vector.length; k++) vector[k] += model.weights[offset+k] * scale;
    }
  }
  const magnitude = Math.hypot(...vector);
  if (magnitude) for (let k = 0; k < vector.length; k++) vector[k] /= magnitude;
  return {vector, words:considered.length, recognized, coverage: considered.length ? recognized/considered.length : 0};
}

function cosine(left, right) {
  let dot = 0;
  for (let i=0; i<left.length; i++) dot += left[i] * right[i];
  return Math.max(-1, Math.min(1,dot));
}

function getRepresentatives() {
  if (representatives) return representatives;
  representatives = Object.fromEntries(groups.map(group => [group, SEMANTIC_PROTOTYPES[group].map(text => embedSemanticText(text).vector)]));
  return representatives;
}

export function semanticMatch(text) {
  const {vector,words,recognized,coverage} = embedSemanticText(text);
  const prototypes = getRepresentatives();
  const scores = Object.fromEntries(groups.map(group => {
    const ranked = prototypes[group].map(example => cosine(vector,example)).sort((a,b) => b-a);
    return [group, (ranked[0] + ranked[1]) / 2];
  }));
  const [[candidate,similarity], [,second]] = Object.entries(scores).sort((a,b) => b[1]-a[1]);
  return {model:SEMANTIC_MODEL,candidate:recognized ? candidate : null,similarity,margin:similarity-second,coverage,recognized,words,scores};
}
