import 'reflect-metadata';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {OidcIdentityProvider} from './oidc-identity.provider.js';
import {integrations,users,userIdentities} from '@cyris/db';

test('OIDC verifies signature, claims and browser-bound state before provisioning',async()=>{
  const issuer='https://oidc-test.example.invalid',clientId='cyris-test',providerId='00000000-0000-4000-8000-000000000001';
  const config={issuerUrl:issuer,clientId,jitEnabled:true,allowedEmailDomains:[],scopes:['openid','email']};
  const {publicKey,privateKey}=await generateKeyPair('RS256');
  const other=await generateKeyPair('RS256');
  const jwk={...await exportJWK(publicKey),kid:'fixture',alg:'RS256',use:'sig'};
  const state=new Map<string,string>();
  let token='',exchangeCount=0,existingEmail=false;
  const inserts:unknown[]=[];
  const db={
    select(){return {from(table:unknown){return {innerJoin(){return this;},where(){return this;},async limit(){
      if(table===integrations)return [{config}];
      if(table===userIdentities)return [];
      if(table===users)return existingEmail?[{id:'existing'}]:[];
      throw Error('Unexpected query');
    }}}};},
    insert(){return {async values(value:unknown){inserts.push(value);}};},
    async transaction(fn:(tx:unknown)=>Promise<unknown>){return fn(db);},
  };
  const redis={async set(key:string,value:string){state.set(key,value);},async getdel(key:string){const value=state.get(key);state.delete(key);return value??null;}};
  const provider=new OidcIdentityProvider({client:db} as never,{getSecret:async()=>null} as never,{client:redis} as never,{values:{PUBLIC_WEB_URL:'https://cyris.example.invalid'}} as never);
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async(input)=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    if(url===issuer+'/.well-known/openid-configuration')return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks'});
    if(url===issuer+'/token'){exchangeCount++;return Response.json({id_token:token});}
    if(url===issuer+'/jwks')return Response.json({keys:[jwk]});
    throw Error('Unexpected outbound request');
  };
  try{
    const browserBinding=randomBytes(32).toString('hex');
    async function flow(overrides:Record<string,unknown>={},signingKey=privateKey,binding=browserBinding){
      const authorization=await provider.generateAuthorizationUrl(providerId,browserBinding);
      const nonce=new URL(authorization.authorizationUrl).searchParams.get('nonce');
      const now=Math.floor(Date.now()/1000);
      token=await new SignJWT({iss:issuer,aud:clientId,sub:'synthetic-subject',iat:now,exp:now+120,nonce,email:'new@example.invalid',email_verified:true,name:'Synthetic user',...overrides})
        .setProtectedHeader({alg:'RS256',kid:'fixture'}).sign(signingKey);
      const credentials={providerId,code:'synthetic-code',state:authorization.state,browserBinding:binding};
      return {credentials,result:await provider.authenticate(credentials)};
    }
    const before=exchangeCount;
    assert.equal((await flow({},privateKey,randomBytes(32).toString('hex'))).result,null);
    assert.equal(exchangeCount,before);
    assert.equal((await flow({},other.privateKey)).result,null);
    assert.equal((await flow({nonce:'different'})).result,null);
    assert.equal((await flow({iss:'https://other.example.invalid'})).result,null);
    assert.equal((await flow({aud:'other-client'})).result,null);
    assert.equal((await flow({exp:Math.floor(Date.now()/1000)-60})).result,null);
    assert.equal((await flow({email_verified:false})).result,null);
    existingEmail=true;
    assert.equal((await flow()).result,null);
    existingEmail=false;
    assert.equal(inserts.length,0);
    const valid=await flow();
    assert.ok(valid.result?.providerSubject.startsWith('oidc:'));
    assert.equal(inserts.length,2);
    assert.equal(await provider.authenticate(valid.credentials),null);
    assert.equal(inserts.length,2);
  }finally{globalThis.fetch=oldFetch;}
});
