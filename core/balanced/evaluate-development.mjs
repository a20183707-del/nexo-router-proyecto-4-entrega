import {readFile} from "node:fs/promises";
import {classify,estimateTokens,makeEstimate} from "../engine.mjs";
import {classify as v3} from "../engine-v3.mjs";
import {CORPUS} from "../benchmark.mjs";
import {HOLDOUT} from "../holdout.mjs";
import {BALANCED_TIERS as tiers,ROUTING_LOSS} from "./policy.mjs";
import {summarize} from "../../scripts/compare-versions.mjs";

const third=JSON.parse(await readFile(new URL("../corpus-ciego-v3.json",import.meta.url))).cases;
const modelPrice=(model,tokens)=>makeEstimate(model,tokens,128).costUsd;

function evaluate(group,rows) {
  const annotated=rows.map(row=>({...row,
    semantic:v3(row.prompt,"adaptive",{classifier:"semantic"}).tier,
    balanced:classify(row.prompt,"adaptive",{classifier:"balanced"}).tier}));
  const results={};
  for(const key of ["semantic","balanced"]){
    const stats=summarize(annotated,key);
    let overrouted=0,underrouted=0,premiumToEconomy=0,aboveReferenceUsd=0,totalCostUsd=0,totalPenalty=0;
    for(const row of annotated){
      const selected=tiers.indexOf(row[key]), expected=tiers.indexOf(row.expectedTier);
      const tokens=estimateTokens(row.prompt);
      const cost=modelPrice(row[key],tokens);
      totalCostUsd+=cost;
      totalPenalty+=ROUTING_LOSS[expected][selected];
      if(selected>expected){overrouted++;aboveReferenceUsd+=cost-modelPrice(row.expectedTier,tokens);}
      if(selected<expected)underrouted++;
      if(expected===2&&selected===0)premiumToEconomy++;
    }
    results[key]={...stats,overrouted,underrouted,premiumToEconomy,totalPenalty,meanPenalty:totalPenalty/rows.length,aboveReferenceUsd,totalCostUsd,usdPer1000:1000*totalCostUsd/rows.length};
  }
  return {group,cases:rows.length,results};
}
const report={scope:"Desarrollo con 126 consultas ya conocidas y empleadas para ajustar los coeficientes V4. No es validación ciega. La proyección monetaria usa tarifas históricas, entrada estimada y 128 tokens de salida comunes. El sobrecosto suma solo excesos positivos contra el nivel esperado.",
  tierOrder:tiers,outputTokens:128,development:[evaluate("V1",CORPUS),evaluate("V2",HOLDOUT),evaluate("V3",third),evaluate("Combinado",[...CORPUS,...HOLDOUT,...third])]};
console.log(JSON.stringify(report,null,2));
