// Fixed before evaluating new V4 cases. Rows are true levels; columns are chosen levels.
export const BALANCED_TIERS = ["economy","standard","premium"];
export const BALANCED_INTENTS = ["simple","generation","reasoning"];
export const ROUTING_LOSS = [[0,1,3],[2,0,1],[5,2,0]];

export function predictBalanced(values,weights,bias) {
  const logits=weights.map((coef,k)=>coef.reduce((a,w,i)=>a+w*values[i],bias[k]));
  const max=Math.max(...logits);
  const exp=logits.map(v=>Math.exp(v-max));
  const sum=exp.reduce((a,b)=>a+b,0);
  const probabilities=exp.map(v=>v/sum);
  const expectedLoss=BALANCED_TIERS.map((_,k)=>probabilities.reduce((a,p,j)=>a+p*ROUTING_LOSS[j][k],0));
  const choice=expectedLoss.indexOf(Math.min(...expectedLoss));
  return {probabilities,expectedLoss,choice};
}
