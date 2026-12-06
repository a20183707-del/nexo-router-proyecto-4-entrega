export const DEFAULT_CLASSIFIER='balanced';
const strategies = ['adaptive','economy','standard','premium'];
export function deviceOptions(source={}) {
  const standard=source.standardThreshold,premium=source.premiumThreshold;
  const valid=Number.isInteger(standard)&&Number.isInteger(premium)&&standard>=1&&premium<=100&&standard<premium;
  return {strategy:strategies.includes(source.strategy)?source.strategy:'adaptive',
    classifier:['rules','hybrid','semantic','balanced'].includes(source.classifier)?source.classifier:DEFAULT_CLASSIFIER,standardThreshold:valid?standard:35,premiumThreshold:valid?premium:70};
}
// A receipt belongs to a single live iframe. Re-rendering the laboratory cannot replay it.
export function deviceHistoryReceiver(record) {
  const seen=new Set();
  return data=>{
    const {recordId,prompt,result}=data||{};
    if(typeof recordId!=='string'||!recordId||seen.has(recordId)||typeof prompt!=='string'||!prompt.trim()||
       !result||!['cpu','gpu'].includes(result.mode)||!['economy','standard','premium'].includes(result.tier)||
       typeof result.model!=='string'||!result.model||typeof result.answer!=='string'||!result.answer.trim()||
       !Array.isArray(result.reasons)||!Number.isFinite(result.score))return false;
    seen.add(recordId);
    record(prompt,{...result,requestId:recordId,costUsd:null,baselineUsd:null,savingsUsd:null,savingsPct:null});
    return true;
  };
}
