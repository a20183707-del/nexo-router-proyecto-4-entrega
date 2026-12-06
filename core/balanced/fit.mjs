import { readFile,writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { CORPUS } from "../benchmark.mjs";
import { HOLDOUT } from "../holdout.mjs";
import { balancedFeatures } from "./features.mjs";
import { predictBalanced,BALANCED_TIERS } from "./policy.mjs";

const url=(p)=>new URL(p,import.meta.url);
const v3=JSON.parse(await readFile(url("../corpus-ciego-v3.json"),"utf8")).cases;
const groups=[CORPUS,HOLDOUT,v3];
const sha=x=>createHash("sha256").update(x).digest("hex");
const hp={epochs:700,learningRate:0.25,l2:0.012};
const training=groups.map(g=>g.map(row=>({label:BALANCED_TIERS.indexOf(row.expectedTier),x:balancedFeatures(row.prompt).values})));
function fit(rows) {
  const dim=rows[0].x.length;
  const weights=Array.from({length:3},()=>Array(dim).fill(0));
  const bias=[0,0,0];
  for(let epoch=0;epoch<hp.epochs;epoch++){
    const grads=weights.map(w=>w.map(n=>n*hp.l2));
    const biasGrads=[0,0,0];
    for(const {label,x} of rows) {
      const {probabilities}=predictBalanced(x,weights,bias);
      for(let k=0;k<3;k++){
        const delta=(probabilities[k]-Number(k===label))/rows.length;
        biasGrads[k]+=delta;
        for(let j=0;j<dim;j++)grads[k][j]+=delta*x[j];
      }
    }
    for(let k=0;k<3;k++){
      bias[k]-=hp.learningRate*biasGrads[k];
      for(let j=0;j<dim;j++)weights[k][j]-=hp.learningRate*grads[k][j];
    }
  }
  return {weights,bias};
}
const model=fit(training.flat());
const round=x=>Number(x.toFixed(9));
if(process.argv.includes("--write")){
  const output="// Reproducible with node core/balanced/fit.mjs --write. Contains only aggregate coefficients.\n"+
    "export const BALANCED_WEIGHTS = "+JSON.stringify(model.weights.map(w=>w.map(round)))+";\n"+
    "export const BALANCED_BIAS = "+JSON.stringify(model.bias.map(round))+";\n";
  await writeFile(url("./coefficients.mjs"),output);
}
const heldOut=training.map((test,i)=>{
  const fitModel=fit(training.filter((_,j)=>j!==i).flat());
  const confusion=Array.from({length:3},()=>[0,0,0]);
  for(const row of test)confusion[row.label][predictBalanced(row.x,fitModel.weights,fitModel.bias).choice]++;
  return {omittedBank:["V1","V2","V3"][i],count:test.length,confusion};
});
const manifest={policy:"balanced-v4",hyperparameters:hp,
  counts:groups.map(g=>g.length), corpusFingerprints:groups.map(g=>sha(JSON.stringify(g))),heldOut};
process.stdout.write(JSON.stringify(manifest,null,2)+"\n");
