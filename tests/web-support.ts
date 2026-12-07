import { installDialogSupport } from './dialog-support.js';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { createServer, type ViteDevServer } from 'vite';
import type { Session } from '../apps/web/src/types.js';
import { setupTestApp } from './support.js';

export type WebRequest = {url:URL;init?:RequestInit;next:()=>Promise<Response>};

export async function setupWebTest(t:TestContext) {
  let root:Root | undefined,vite:ViteDevServer | undefined,dom:JSDOM | undefined;
  const originalFetch=globalThis.fetch;
  const previous=new Map<string,PropertyDescriptor | undefined>();
  let handler:((request:WebRequest)=>Promise<Response>) | undefined;
  const requests:{path:string;method:string;body:any}[]=[];
  t.after(async()=>{
    try {if(root) await act(async()=>root!.unmount());await vite?.close();}
    finally {
      globalThis.fetch=originalFetch;dom?.window.close();
      for(const [key,descriptor] of previous) {
        if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
      }
    }
  });
  const context=await setupTestApp(t);
  dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:context.base});
  const window=dom.window;
  installDialogSupport(window);
  for(const [key,value]of Object.entries({window,document:window.document,sessionStorage:window.sessionStorage,FormData:window.FormData,
    Event:window.Event,HTMLElement:window.HTMLElement,HTMLInputElement:window.HTMLInputElement,HTMLSelectElement:window.HTMLSelectElement,
    HTMLFormElement:window.HTMLFormElement,IS_REACT_ACT_ENVIRONMENT:true})) {
    previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  globalThis.fetch=(input,init)=>{
    const url=new URL(typeof input==='string' ? input : input instanceof URL ? input.href : input.url,context.base);
    assert.equal(url.origin,context.base,'UI tests must call only their local test API');
    requests.push({path:url.pathname,method:init?.method ?? 'GET',body:typeof init?.body==='string' ? JSON.parse(init.body) : undefined});
    const next=()=>originalFetch(typeof input==='string' ? url : input,init);
    return handler ? handler({url,init,next}) : next();
  };
  vite=await createServer({configFile:'apps/web/vite.config.ts',envFile:false,
    define:{'import.meta.env.VITE_API_URL':JSON.stringify(context.base)},server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom'});
  const {App}=await vite.ssrLoadModule('/src/app.tsx');
  const {createRoot}=await import('react-dom/client');
  const container=window.document.getElementById('root')!;
  async function unmount(){if(root){await act(async()=>root!.unmount());root=undefined;}}
  async function mount(session?:Session,interceptor?:typeof handler){
    await unmount();handler=interceptor;window.sessionStorage.clear();
    if(session)window.sessionStorage.setItem('restohub.session',JSON.stringify(session));
    root=createRoot(container);await act(async()=>root!.render(createElement(App)));
  }
  async function waitFor(predicate:()=>boolean,message='Expected UI state was not reached'){
    for(let i=0;i<240;i++){
      if(predicate())return;
      await act(async()=>{await pause(25);});
    }
    assert.fail(message+'\n'+container.textContent?.slice(0,1200));
  }
  function button(text:string,partial=false){
    const found=[...container.querySelectorAll<HTMLButtonElement>('button')].find((item)=>partial ? item.textContent?.includes(text) : item.textContent?.trim()===text);
    assert.ok(found,`Missing button: ${text}`);return found;
  }
  async function click(text:string,partial=false){await act(async()=>button(text,partial).click());}
  function field(label:string){
    const node=[...container.querySelectorAll('label')].find((item)=>item.querySelector('span')?.textContent===label);
    const control=node?.querySelector<HTMLInputElement | HTMLSelectElement>('input,select');
    assert.ok(control,`Missing field: ${label}`);return control;
  }
  async function fill(label:string,value:string){
    const control=field(label);
    const prototype=control instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(prototype,'value')!.set!.call(control,value);
      control.dispatchEvent(new window.Event(control instanceof window.HTMLSelectElement ? 'change' : 'input',{bubbles:true}));
    });
  }
  async function check(name:string){
    const control=container.querySelector<HTMLInputElement>(`input[name="${name}"]`);assert.ok(control);
    if(!control.checked)await act(async()=>control.click());
  }
  return {...context,window,container,requests,mount,unmount,waitFor,button,click,field,fill,check,
    intercept:(value:typeof handler)=>{handler=value;},act};
}
