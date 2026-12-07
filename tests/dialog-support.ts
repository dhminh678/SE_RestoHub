import type { JSDOM } from 'jsdom';

export function installDialogSupport(window:JSDOM['window']) {
  Object.defineProperties(window.HTMLDialogElement.prototype,{
    showModal:{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}},
    close:{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}},
  });
}
