'use client';

import { useEffect, useRef, ReactNode } from 'react';

// Keep reminder and completion dialogs above the workspace, including its
// fixed navigation. Native dialogs also contain keyboard focus.
export function ActionDialog({label,children,onClose}:{label:string;children:ReactNode;onClose:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} aria-label={label} className="rd-form-shade"
    onCancel={event=>{event.preventDefault();onClose()}}>
    {children}
  </dialog>;
}
