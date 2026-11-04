import {
  OUTCOME_ADAPTER_KINDS, assertOutcomeInput, assertVerificationBinding,
  defaultOutcomeClassification, outcomeClaim, outcomeDirection, assertOutcomeSemantics,
} from './outcome-contract.mjs';

export const OUTCOME_ADAPTERS=Object.freeze(Object.fromEntries(OUTCOME_ADAPTER_KINDS.map(kind=>[kind,Object.freeze({kind,defaultClassification:defaultOutcomeClassification(kind)})])));

export function adaptOutcomeEvent(input,cycle,options={}) {
  assertOutcomeInput(input);
  const claim=outcomeClaim(input),classification=claim.classification;
  if(input.cycleId!==cycle.cycleId)throw new Error('outcome cycle mismatch');
  assertOutcomeSemantics(claim);
  const verification=options.verification??null;
  if(verification)assertVerificationBinding(verification,claim,cycle,options.now??new Date().toISOString());
  if(classification==='success'&&!verification)throw new Error('success requires real observed outcome evidence verified from owner artifacts');
  return {...claim,direction:outcomeDirection(classification),realObserved:verification!==null,verification};
}
