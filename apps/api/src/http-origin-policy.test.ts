import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { permitsWriteOrigin } from './http-origin-policy.js';

describe('HTTP write origin policy', () => {
  const trusted = 'https://cyris.example.invalid';
  it('accepts canonical browser writes and rejects other origins', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      assert.equal(permitsWriteOrigin(method, { origin: trusted }, trusted), true);
      for (const origin of ['null', '', 'https://other.example.invalid', 'http://cyris.example.invalid', trusted + ':8443', trusted + ', https://other.example.invalid']) {
        assert.equal(permitsWriteOrigin(method, { origin }, trusted), false);
      }
    }
  });
  it('rejects origin-less cross-site browser writes while supporting same-origin and CLI', () => {
    assert.equal(permitsWriteOrigin('POST', {'sec-fetch-site':'cross-site'}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {'sec-fetch-site':'same-site'}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {'sec-fetch-site':'none'}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {'sec-fetch-site':'same-origin'}, trusted), true);
    assert.equal(permitsWriteOrigin('POST', {}, trusted), true);
    assert.equal(permitsWriteOrigin('POST', {referer:trusted+'/work'}, trusted), true);
    assert.equal(permitsWriteOrigin('POST', {referer:'https://other.example.invalid/'}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {referer:'invalid'}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {origin:[trusted,trusted]}, trusted), false);
    assert.equal(permitsWriteOrigin('POST', {origin:'null',referer:trusted}, trusted), false);
  });
  it('keeps safe navigation, preflight and OIDC callback available', () => {
    for (const method of ['GET','HEAD','OPTIONS']) assert.equal(permitsWriteOrigin(method, {origin:'https://other.example.invalid','sec-fetch-site':'cross-site'}, trusted), true);
  });
});

describe('Explicit multi-origin browser policy', () => {
  const inside = 'https://internal.example.invalid';
  const outside = 'https://external.example.invalid';
  const allowed = [inside, outside];
  it('accepts verified browser writes on each approved origin', () => {
    for (const host of allowed) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        assert.equal(permitsWriteOrigin(method, { origin: host, 'sec-fetch-site': 'same-origin' }, allowed), true);
        assert.equal(permitsWriteOrigin(method, { referer: host + '/work', 'sec-fetch-site': 'same-origin' }, allowed), true);
      }
    }
  });
  it('rejects unapproved origins, contradictory metadata and missing browser origin evidence', () => {
    for (const origin of ['null', '', 'https://other.example.invalid', 'http://external.example.invalid', outside + ':8443']) {
      assert.equal(permitsWriteOrigin('POST', { origin, 'sec-fetch-site': 'same-origin' }, allowed), false);
    }
    for (const site of ['cross-site', 'same-site', 'none']) {
      assert.equal(permitsWriteOrigin('POST', { origin: outside, 'sec-fetch-site': site }, allowed), false);
    }
    assert.equal(permitsWriteOrigin('POST', { origin: inside, referer: outside + '/work' }, allowed), false);
    assert.equal(permitsWriteOrigin('POST', { origin: [inside, outside] }, allowed), false);
    assert.equal(permitsWriteOrigin('POST', { 'sec-fetch-site': 'same-origin' }, allowed), false);
    assert.equal(permitsWriteOrigin('POST', { referer: 'https://other.example.invalid/' }, allowed), false);
    assert.equal(permitsWriteOrigin('POST', {}, allowed), true);
  });
  it('retains the existing one-origin behavior with a singleton configuration', () => {
    assert.equal(permitsWriteOrigin('POST', { 'sec-fetch-site': 'same-origin' }, [inside]), true);
    assert.equal(permitsWriteOrigin('POST', { origin: outside }, [inside]), false);
  });
});
