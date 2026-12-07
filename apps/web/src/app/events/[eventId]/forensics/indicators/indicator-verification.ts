import { IndicatorVerificationState, type IndicatorVerificationStateValue } from '@cyris/contracts';

export const INDICATOR_VERIFICATION_OPTIONS=Object.values(IndicatorVerificationState);
export const DEFAULT_INDICATOR_VERIFICATION=IndicatorVerificationState.UNVERIFIED;

const labels={
  UNVERIFIED: ['Unverified','Neověřeno','Nicht verifiziert','Niezweryfikowany'],
  SUSPICIOUS: ['Suspicious','Podezřelý','Verdächtig','Podejrzany'],
  CONFIRMED_MALICIOUS: ['Confirmed malicious','Potvrzený škodlivý','Bestätigt schädlich','Potwierdzony złośliwy'],
  BENIGN: ['Benign','Neškodný','Unbedenklich','Nieszkodliwy'],
} satisfies Record<IndicatorVerificationStateValue, readonly [string,string,string,string]>;

export function indicatorVerificationLabel(state:string,locale:string):string{
  if(!Object.prototype.hasOwnProperty.call(labels,state))return state;
  return labels[state as IndicatorVerificationStateValue][locale==='cs'?1:locale==='de'?2:locale==='pl'?3:0];
}

export function matchesIndicatorVerification(state:string,filter:string):boolean{
  return filter===''||state===filter;
}
