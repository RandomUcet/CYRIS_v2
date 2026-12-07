type ReportFields={methodology:string;findings:string;conclusion:string};
type StoredReport={ [K in keyof ReportFields]?: string|null };

// Send changed fields only. An explicit empty string clears saved text;
// undefined means no update in the API contract.
export function buildForensicReportPatch(stored:StoredReport,draft:ReportFields):Partial<ReportFields>{
  const patch:Partial<ReportFields>={};
  for(const key of ['methodology','findings','conclusion'] as const){
    if(draft[key]!== (stored[key]??''))patch[key]=draft[key].trim();
  }
  return patch;
}

export function blocksForensicChildMutation(canWork:boolean,dirty:boolean,busy:boolean):boolean{
  return !canWork||dirty||busy;
}
