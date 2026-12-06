import { classify, runDemo } from '../core/engine.mjs';
import { resolveArithmetic, validateArithmeticOutput } from '../core/arithmetic.mjs';
import { resolveSupport } from '../core/support.mjs';

export function localAnswer(prompt,strategy,options) {
  const started=performance.now();
  const arithmetic=resolveArithmetic(prompt);
  if (arithmetic) {
    const route=classify(prompt,strategy,options);
    return {...route,mode:'calculation',method:'arithmetic',provider:'local',model:null,modelId:null,providerCalls:0,
      answerKind:arithmetic.errorCode?'missing-input':'calculation',answer:arithmetic.answer,
      calculation:{type:'arithmetic',expression:arithmetic.expression,result:arithmetic.result,...(arithmetic.errorCode?{errorCode:arithmetic.errorCode}:{})},
      inputTokens:null,outputTokens:null,tokenSource:null,costUsd:null,baselineUsd:null,savingsUsd:null,savingsPct:null,
      latencyMs:performance.now()-started};
  }
  const candidate=runDemo(prompt,strategy,options);
  if (['calculation','missing-input'].includes(candidate.answerKind)) {
    return {...candidate,mode:'calculation',method:candidate.calculation?.type||'validate-parameters',
      model:null,provider:null,inputTokens:null,outputTokens:null,tokenSource:null,
      costUsd:null,baselineUsd:null,savingsUsd:null,savingsPct:null,latencyMs:performance.now()-started};
  }
  const support=resolveSupport(prompt);
  if (!support) return null;
  const route=classify(prompt,strategy,options);
  return {...route,...support,reasons:[...route.reasons,...support.reasons],latencyMs:performance.now()-started};
}

export function checkDeviceAnswer(prompt, answer) {
  const calculation=resolveArithmetic(prompt);
  return calculation?validateArithmeticOutput(calculation,answer):null;
}

export function validationMessage(validation) {
  if (!validation) return '';
  const expected=validation.expected==null?'':' Resultado esperado: '+validation.expected+'.';
  if (validation.status==='confirmed') return 'Resultado comprobado.'+expected;
  if (validation.status==='incorrect') return 'Resultado incorrecto.'+expected;
  if (validation.status==='unverified') return 'Formato sin verificar.'+expected;
  return '';
}
