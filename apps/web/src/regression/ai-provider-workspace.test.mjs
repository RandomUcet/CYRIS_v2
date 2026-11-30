import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('AI provider actions remain visible and operations are serialized',()=>{
 const page=read('app/admin/settings/integrations/ai/page.tsx');
 assert.match(page,/section className=\{styles.others\}/);
 assert.doesNotMatch(page,/<details className=\{styles.others\}/);
 assert.match(page,/operationLock.current \|\| refreshing \|\| editor/);
 assert.match(page,/previous.map\(item => byId.get\(item.id\)!\)/);
 const editor=read('app/admin/settings/integrations/ai/ProviderEditor.tsx');
 assert.match(editor,/if \(submitLock.current\) return/);
});
test('AI provider workspace keys exist in all four locales',()=>{
 const dict=read('lib/i18n.ts');
 for(const key of ["ai.settings.load","ai.settings.checkFailed","ai.settings.saveFailed","ai.settings.denied","ai.settings.missing","ai.settings.migration","ai.settings.other","ai.settings.add","ai.settings.edit","ai.settings.empty","ai.settings.description","ai.settings.operational","ai.settings.degraded","ai.settings.connectionError","ai.settings.notChecked","ai.settings.embeddings","ai.settings.useSpark","ai.settings.useProvider","ai.settings.saving","ai.settings.on","ai.settings.off","ai.settings.connection","ai.settings.timeout","ai.settings.key","ai.settings.saved","ai.settings.noKey","ai.settings.tlsOn","ai.settings.tlsOff","ai.settings.capabilities","ai.settings.lastCheck","ai.settings.checking","ai.settings.test","ai.settings.error","ai.settings.unchecked","ai.settings.inference","ai.settings.inferenceHelp","ai.settings.generating","ai.settings.testGeneration","ai.settings.inferenceOk","ai.settings.inferenceFail","ai.settings.editorFailed","ai.settings.name","ai.settings.chatEndpoint","ai.settings.chatModel","ai.settings.embeddingEndpoint","ai.settings.sharedEndpoint","ai.settings.embeddingModel","ai.settings.optionalKey","ai.settings.replaceKey","ai.settings.removeKey","ai.settings.timeoutSeconds","ai.settings.verifyTLS","ai.settings.activeProvider","ai.settings.switchWarning","ai.settings.deleteConfirm"]) assert.equal(dict.split("'"+key+"':").length-1,4,key);
});
