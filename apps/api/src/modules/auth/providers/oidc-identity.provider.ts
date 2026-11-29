import { Injectable, Logger, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { randomBytes, createHash } from 'node:crypto';
import * as jose from 'jose';
import { eq, and, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import { IntegrationSecretService } from '../../integrations/integration-secret.service.js';
import { QueueService } from '../../queue/queue.service.js';
import { ConfigService } from '../../config/config.service.js';
import {
  users,
  userIdentities,
  integrations,
  IntegrationCategory,
  IdentityProviderType,
  UserStatus,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import type { IIdentityProvider, AuthenticatedIdentity } from './identity-provider.interface.js';
import type { OidcConfig } from '@cyris/contracts';

function base64UrlEncode(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface OidcDiscovery {
  issuer:string;
  authorization_endpoint:string;
  token_endpoint:string;
  jwks_uri:string;
  userinfo_endpoint?:string;
}

function trustedHttpsUrl(value:unknown):URL {
  if(typeof value!=='string')throw new Error('OIDC endpoint missing');
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new Error('OIDC requires HTTPS endpoints');
  return url;
}

async function discoverOidc(issuer:string):Promise<OidcDiscovery>{
  trustedHttpsUrl(issuer);
  const response=await fetch(issuer.replace(/\/$/,'')+'/.well-known/openid-configuration',{
    signal:AbortSignal.timeout(3000),redirect:'error',
  });
  if(!response.ok)throw new Error('OIDC discovery unavailable');
  const data=await response.json() as Partial<OidcDiscovery>;
  if(data.issuer!==issuer)throw new Error('OIDC discovery issuer mismatch');
  trustedHttpsUrl(data.authorization_endpoint);
  trustedHttpsUrl(data.token_endpoint);
  trustedHttpsUrl(data.jwks_uri);
  if(data.userinfo_endpoint)trustedHttpsUrl(data.userinfo_endpoint);
  return data as OidcDiscovery;
}

export interface OidcAuthRequest {
  providerId: string;
  code: string;
  state: string;
  browserBinding:string;
}

@Injectable()
export class OidcIdentityProvider implements IIdentityProvider {
  readonly type = IdentityProviderType.OIDC;
  private readonly logger = new Logger(OidcIdentityProvider.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly secretService: IntegrationSecretService,
    private readonly queueService: QueueService,
    private readonly configService: ConfigService
  ) {}

  private get redis() {
    return this.queueService.client;
  }

  /**
   * Generates authorization URL, state, nonce, and PKCE challenge.
   */
  async generateAuthorizationUrl(providerId: string,browserBinding:string): Promise<{ authorizationUrl: string; state: string }> {
    const db = this.databaseService.client;
    const [providerRow] = await db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, providerId),
          eq(integrations.category, IntegrationCategory.OIDC),
          eq(integrations.enabled, true)
        )
      )
      .limit(1);

    if (!providerRow) {
      throw new BadRequestException(`OIDC provider '${providerId}' not found or disabled`);
    }

    const config = providerRow.config as OidcConfig;
    if(!/^[a-f0-9]{64}$/.test(browserBinding))throw new BadRequestException('OIDC browser binding missing');
    const discovery=await discoverOidc(config.issuerUrl).catch(()=>{throw new BadRequestException('OIDC provider discovery unavailable');});
    const state = randomBytes(24).toString('hex');
    const nonce = randomBytes(24).toString('hex');
    const codeVerifier = base64UrlEncode(randomBytes(32));
    const codeChallenge = base64UrlEncode(createHash('sha256').update(codeVerifier).digest());

    // Store state with 10m TTL in Redis
    const stateKey = `oidc:state:${state}`;
    await this.redis.set(
      stateKey,
      JSON.stringify({
        providerId,
        nonce,
        codeVerifier,
        browserHash:createHash('sha256').update(browserBinding).digest('hex'),
        issuer:config.issuerUrl,
        clientId:config.clientId,
      }),
      'EX',
      600
    );

    const authorizationEndpoint=new URL(discovery.authorization_endpoint);

    const publicBaseUrl = this.configService.values.PUBLIC_WEB_URL || 'http://localhost:3000';
    const redirectUri = `${publicBaseUrl}/api/auth/oidc/${providerId}/callback`;

    const scopes = [...new Set(['openid',...(config.scopes || ['profile','email'])])].join(' ');
    const params = new URLSearchParams({
      client_id: config.clientId,
      response_type: 'code',
      scope: scopes,
      redirect_uri: redirectUri,
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    for(const [key,value] of params)authorizationEndpoint.searchParams.set(key,value);
    return {
      authorizationUrl: authorizationEndpoint.toString(),
      state,
    };
  }

  /**
   * Authenticates user via OIDC authorization code and state validation.
   */
  async authenticate(credentials: unknown): Promise<AuthenticatedIdentity | null> {
    const creds = credentials as OidcAuthRequest;
    if(typeof creds?.providerId!=='string'||typeof creds.code!=='string'||!creds.code||creds.code.length>8192||
      typeof creds.state!=='string'||!/^[a-f0-9]{48}$/.test(creds.state)||
      typeof creds.browserBinding!=='string'||!/^[a-f0-9]{64}$/.test(creds.browserBinding)) {
      return null;
    }

    // 1. Validate state from Redis (single-use)
    const stateKey = `oidc:state:${creds.state}`;
    const rawState = await this.redis.getdel(stateKey);
    if (!rawState) {
      this.logger.warn(`OIDC authentication rejected: invalid or expired state`);
      return null;
    }
    let saved:{providerId?:string;nonce?:string;codeVerifier?:string;browserHash?:string;issuer?:string;clientId?:string};
    try{saved=JSON.parse(rawState);}catch{return null;}
    const {providerId,nonce,codeVerifier}=saved;
    if(!providerId||!nonce||!codeVerifier||saved.browserHash!==createHash('sha256').update(creds.browserBinding).digest('hex'))return null;
    if (providerId !== creds.providerId) {
      this.logger.warn(`OIDC state providerId mismatch`);
      return null;
    }

    const db = this.databaseService.client;
    const [providerRow] = await db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, providerId),
          eq(integrations.category, IntegrationCategory.OIDC),
          eq(integrations.enabled, true)
        )
      )
      .limit(1);

    if (!providerRow) {
      this.logger.warn(`OIDC provider not found: ${providerId}`);
      return null;
    }

    const config = providerRow.config as OidcConfig;
    if(saved.issuer!==config.issuerUrl||saved.clientId!==config.clientId)return null;
    const clientSecret = await this.secretService.getSecret(providerId, 'CLIENT_SECRET');

    const publicBaseUrl = this.configService.values.PUBLIC_WEB_URL || 'http://localhost:3000';
    const redirectUri = `${publicBaseUrl}/api/auth/oidc/${providerId}/callback`;

    // 3. Exchange code for tokens
    try {
      const discovery=await discoverOidc(config.issuerUrl);
      const tokenEndpoint=discovery.token_endpoint;
      const tokenParams = new URLSearchParams({
        grant_type: 'authorization_code',
        code: creds.code,
        redirect_uri: redirectUri,
        client_id: config.clientId,
        code_verifier: codeVerifier,
      });

      if (clientSecret) {
        tokenParams.append('client_secret', clientSecret);
      }

      const tokenRes = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
        signal: AbortSignal.timeout(5000),
        redirect:'error',
      });

      if (!tokenRes.ok) {
        this.logger.warn(`OIDC token exchange failed: ${tokenRes.status}`);
        return null;
      }

      const tokenData=await tokenRes.json() as {id_token?:unknown;access_token?:unknown};
      if(typeof tokenData.id_token!=='string')return null;
      const keySet=jose.createRemoteJWKSet(trustedHttpsUrl(discovery.jwks_uri),{timeoutDuration:3000});
      const {payload:claims}=await jose.jwtVerify(tokenData.id_token,keySet,{
        issuer:discovery.issuer,audience:config.clientId,
        algorithms:['RS256','RS384','RS512','PS256','PS384','PS512','ES256','ES384','ES512','EdDSA'],
        requiredClaims:['sub','iss','aud','exp','iat','nonce'],
        clockTolerance:5,
      });
      if(claims.nonce!==nonce||typeof claims.sub!=='string'||!claims.sub||claims.sub.length>255)return null;
      if((Array.isArray(claims.aud)&&claims.aud.length>1&&claims.azp!==config.clientId)||
        (claims.azp!==undefined&&claims.azp!==config.clientId))return null;
      const subject=claims.sub;
      const emailKey=config.claimMappings?.email??'email',nameKey=config.claimMappings?.displayName??'name';
      let email=claims.email_verified===true&&typeof claims[emailKey]==='string'?String(claims[emailKey]):undefined;
      let displayName=typeof claims[nameKey]==='string'?String(claims[nameKey]):undefined;
      if((!email||!displayName)&&discovery.userinfo_endpoint&&typeof tokenData.access_token==='string'){
        const response=await fetch(discovery.userinfo_endpoint,{
          headers:{Authorization:`Bearer ${tokenData.access_token}`},signal:AbortSignal.timeout(5000),redirect:'error',
        });
        if(response.ok){
          const info=await response.json() as Record<string,unknown>;
          if(info.sub!==subject)return null;
          if(!email&&info.email_verified===true&&typeof info[emailKey]==='string')email=String(info[emailKey]);
          if(!displayName&&typeof info[nameKey]==='string')displayName=String(info[nameKey]);
        }
      }
      const finalEmail=email?.trim().toLowerCase();
      if(finalEmail&&(finalEmail.length>255||!/^[^\s@]+@[^\s@]+$/.test(finalEmail)||finalEmail.endsWith('@test.cyris.invalid')))return null;
      const finalDisplayName=(displayName||subject).trim().slice(0,255)||subject;
      if(config.allowedEmailDomains?.length){
        const domain=finalEmail?.split('@')[1];
        if(!domain||!config.allowedEmailDomains.map(x=>x.toLowerCase()).includes(domain))return null;
      }

      // 6. Identity Resolution & Controlled JIT Provisioning
      const normalizedSubject=subject;
      const scopedSubject='oidc:'+createHash('sha256').update(JSON.stringify([providerId,discovery.issuer,subject])).digest('hex');
      const [existingIdentity] = await db
        .select({
          identity: userIdentities,
          user: users,
        })
        .from(userIdentities)
        .innerJoin(users, eq(userIdentities.userId, users.id))
        .where(
          and(
            eq(userIdentities.providerType, IdentityProviderType.OIDC),
            or(eq(userIdentities.providerSubject,scopedSubject),and(eq(userIdentities.providerSubject,normalizedSubject),sql`${userIdentities.metadata}->>'providerId' = ${providerId}`,sql`${userIdentities.metadata}->>'issuer' = ${discovery.issuer}`))
          )
        )
        .limit(1);

      if (existingIdentity) {
        if(existingIdentity.identity.providerSubject!==scopedSubject){
          // Legacy email-linked accounts must be explicitly reviewed, not silently trusted.
          const identities=await db.select({id:userIdentities.id}).from(userIdentities).where(eq(userIdentities.userId,existingIdentity.user.id));
          if(identities.length!==1)return null;
        }
        if (existingIdentity.user.status !== UserStatus.ACTIVE || (existingIdentity.user.testExpiresAt&&existingIdentity.user.testExpiresAt<=new Date())) {
          this.logger.warn(`OIDC login denied: user account is disabled`);
          return null;
        }

        await db
          .update(users)
          .set({ lastLoginAt: new Date(), updatedAt: new Date() })
          .where(eq(users.id, existingIdentity.user.id));

        return {
          userId: existingIdentity.user.id,
          identityId: existingIdentity.identity.id,
          providerType: IdentityProviderType.OIDC,
          providerSubject: existingIdentity.identity.providerSubject,
        };
      }

      // Check JIT provisioning policy
      if (config.jitEnabled === false) {
        this.logger.warn('OIDC JIT provisioning is disabled');
        return null;
      }

      // Verified email is required for new accounts, but it never establishes
      // ownership of an existing local, directory or federated account.
      if(!finalEmail)return null;
      return await db.transaction(async tx=>{
        const [existing]=await tx.select({id:users.id}).from(users).where(eq(users.email,finalEmail)).limit(1);
        if(existing)return null;
        const userId=generateId(),identityId=generateId();
        await tx.insert(users).values({id:userId,email:finalEmail,displayName:finalDisplayName,status:UserStatus.ACTIVE,lastLoginAt:new Date()});
        await tx.insert(userIdentities).values({
          id:identityId,userId,providerType:IdentityProviderType.OIDC,providerSubject:scopedSubject,
          metadata:{providerId,issuer:discovery.issuer},
        });
        return {userId,identityId,providerType:IdentityProviderType.OIDC,providerSubject:scopedSubject};
      });
    } catch (err) {
      // Safe error boundary: Unreachable / DNS failure never breaks local login
      this.logger.warn('OIDC authentication rejected');
      return null;
    }
  }
}
