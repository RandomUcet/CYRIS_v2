export type IntakeTeam={id:string;name:string};

// Null means the current workspace has not been resolved, not zero eligible teams.
export function medicalTeamScope(eventId:string,workspace:{eventId:string;unitIds?:readonly string[]}|null):string|null{
  return workspace?.eventId===eventId?JSON.stringify([...new Set(workspace.unitIds??[])].sort()):null;
}

export function canSubmitMedicalIntake(input:{canCreate:boolean;submitting:boolean;teamsReady:boolean;teams:readonly IntakeTeam[];selected?:string}):boolean{
  if(!input.canCreate||input.submitting||!input.teamsReady)return false;
  // The backend intentionally retains its owner-only fallback for zero teams
  // and auto-resolves one eligible team. Only ambiguous membership needs choice.
  return input.teams.length<=1||input.teams.some(team=>team.id===input.selected);
}
