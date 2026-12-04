import { useEffect, useState } from 'react';

/** Offset a fixed action above an overlay keyboard without assuming one keyboard height. */
export function keyboardGeometry(layoutHeight:number,visualHeight:number,offsetTop:number) {
  return Math.max(0,Math.round(layoutHeight-visualHeight-offsetTop));
}

export function useMobileViewport(enabled:boolean) {
  const [state,setState]=useState({offset:0,keyboard:false});
  useEffect(()=>{
    if (!enabled) return;
    const viewport=window.visualViewport;
    let fullHeight=viewport?.height ?? window.innerHeight;
    const measure=()=>{
      const height=viewport?.height ?? window.innerHeight;
      const editing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
      if (!editing) fullHeight=Math.max(fullHeight,height);
      const compressed=fullHeight-height>120;
      const overlap=keyboardGeometry(window.innerHeight,height,viewport?.offsetTop ?? 0);
      setState((previous)=>{
        // Keep the action in place while an input blurs, until the keyboard viewport recovers.
        const keyboard=compressed && (editing || previous.keyboard);
        const offset=keyboard ? overlap : 0;
        return previous.offset===offset && previous.keyboard===keyboard ? previous : {offset,keyboard};
      });
    };
    viewport?.addEventListener('resize',measure);
    viewport?.addEventListener('scroll',measure);
    window.addEventListener('resize',measure);
    document.addEventListener('focusin',measure);
    document.addEventListener('focusout',measure);
    measure();
    return ()=>{
      viewport?.removeEventListener('resize',measure);viewport?.removeEventListener('scroll',measure);
      window.removeEventListener('resize',measure);document.removeEventListener('focusin',measure);document.removeEventListener('focusout',measure);
    };
  },[enabled]);
  return state;
}
