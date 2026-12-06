import {balancedFeatures} from "./features.mjs";
import {BALANCED_WEIGHTS,BALANCED_BIAS} from "./coefficients.mjs";
import {predictBalanced,BALANCED_INTENTS,BALANCED_TIERS} from "./policy.mjs";

export function calibratedRoute(prompt) {
  const {values,signals,semanticEvidence}=balancedFeatures(prompt);
  const {probabilities,expectedLoss,choice}=predictBalanced(values,BALANCED_WEIGHTS,BALANCED_BIAS);
  const candidate=BALANCED_INTENTS[choice];
  const confidence=probabilities[choice];
  const bands=[[5,34],[35,69],[70,98]];
  const [lo,hi]=bands[choice];
  const meanComplexity=probabilities.reduce((sum,p,i)=>sum+p*[12,52,88][i],0);
  const score=Math.max(lo,Math.min(hi,Math.round(meanComplexity)));
  const map=items=>Object.fromEntries(BALANCED_TIERS.map((tier,i)=>[tier,items[i]]));
  const balancedEvidence={policy:"balanced-v4",candidate,probabilities:map(probabilities),expectedLoss:map(expectedLoss),signals,confidence,score};
  const reasons=[...signals.slice(0,3),`La política calibrada asignó la menor pérdida esperada al nivel ${["económico","intermedio","premium"][choice]} (${expectedLoss[choice].toFixed(2)} unidades de penalización).`];
  return {queryType:candidate,score,reasons,balancedEvidence,semanticEvidence:{...semanticEvidence,applied:semanticEvidence.recognized>0}};
}
