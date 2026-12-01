import { Permissions } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import type { AuthorizationService } from '../authorization/authorization.service.js';

const required=[Permissions.COURT_REQUEST_READ,Permissions.COURT_REQUEST_RESPOND] as const;
/** A role assigned in another unit never authorizes an addressed request. */
export async function canRespondToUnit(auth:AuthorizationService,user:AuthenticatedUser & {testExpiresAt?:Date|null},eventId:string,unitId:string|null,txClient?:Parameters<AuthorizationService['eventCapabilities']>[0]['txClient']):Promise<boolean>{
  if(!unitId||user.status!=='ACTIVE'||(user.testExpiresAt&&user.testExpiresAt<=new Date()))return false;
  const grants=await auth.eventCapabilities({user,eventId,unitId,permissions:required,resourceScopes:[],requireUnitMembership:true,txClient});
  return required.every(key=>grants.has(key));
}
