import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createFriendlyNameSettingsServer } from '../friendly-name-settings.mjs';
import { fixture } from './ha-fixture.mjs';

const f=fixture(['balcon']);
const server = createFriendlyNameSettingsServer({catalog:f.catalog,ingressAddress:'127.0.0.1'});

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});

try {
  const address = server.address();
  assert.equal(typeof address, 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const ingressHeaders = { 'X-Ingress-Path': '/api/hassio_ingress/test-token' };

  const direct = await fetch(`${base}/settings`);
  assert.equal(direct.status, 403);

  const page = await fetch(`${base}/settings`, { headers: ingressHeaders });
  assert.equal(page.status, 200);
  const pageHtml = await page.text();
  assert.match(pageHtml, /Prefixul MP este fix/);
  const pageScript = pageHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(pageScript, 'Settings page must contain its client script');
  assert.doesNotThrow(() => new vm.Script(pageScript), 'Settings page client script must compile');

  class FakeElement {
    constructor() {
      this.children = [];
      this.classList = { add() {}, remove() {} };
      this.dataset = {};
      this.textContent = '';
      this.value = '';
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = [...children]; }
    addEventListener() {}
    setAttribute() {}
  }
  const pageElements = {
    reload: new FakeElement(), names: new FakeElement(),
    status: new FakeElement(),
    save: new FakeElement()
  };
  const browserContext = {
    window: { location: { pathname: '/api/hassio_ingress/test-token/settings' } },
    document: {
      getElementById: (id) => pageElements[id],
      createElement: () => new FakeElement()
    },
    fetch: async (endpoint) => {
      assert.equal(endpoint, '/api/hassio_ingress/test-token/settings/api/names');
      return {
        ok: true,
        json: async () => f.catalog.settings()
      };
    }
  };
  vm.runInNewContext(pageScript, browserContext);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pageElements.names.children.length, 2, 'Client script must render discovered receivers');
  assert.equal(pageElements.status.textContent, '1 hub detectat');

  const duplicateSlashPage = await fetch(`${base}//settings`, { headers: ingressHeaders });
  assert.equal(duplicateSlashPage.status, 200);

  const rootPage = await fetch(`${base}/`, { headers: ingressHeaders });
  assert.equal(rootPage.status, 200);

  const url=base+'/settings/api/names';
  const get=async () => (await fetch(url,{headers:ingressHeaders})).json();
  const post=async form=>fetch(url,{method:'POST',headers:{...ingressHeaders,'Content-Type':'application/json'},body:JSON.stringify(form)});
  const form=await get();
  assert.equal(form.items[1].playerInfo.auto,'media_player.balcon');
  assert.equal(form.items[1].switchInfo.auto,'switch.grup_balcon');
  form.items[1].active=false;
  form.items[1].switch='grup_balcon';
  form.items[0].name='MP Casa';
  assert.equal((await post(form)).status,200);
  assert.equal((await post(form)).status,400);
  const updated=await get();
  assert.equal(updated.items[0].name,'Casa');
  assert.equal(updated.items[1].active,false);
  assert.equal(updated.items[1].switch,'switch.grup_balcon');
  assert.equal((await f.defs()).length,1);
  assert.deepEqual(f.calls,[]);
  console.log('PASS: Ingress page, rendered catalog, URL paths, active flag, stale form and no HA switches on save');
} finally { await new Promise(resolve=>server.close(resolve)); }
