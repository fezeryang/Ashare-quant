import React, { useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import './readingTools.css';

const storageKey='research.fontSize';
export function useReadingSize(){
  const [size, change]=useState(()=>{
    const value=Number(localStorage.getItem(storageKey));
    return value>=14 && value<=21 ? value : 16;
  });
  function set(value:number){
    change(value);
    localStorage.setItem(storageKey,String(value));
  }
  const style={'--reading-size':size+'px'} as React.CSSProperties;
  const tools=<div className="reading-size" role="group" aria-label="正文字号">
    <button aria-label="缩小正文" title="缩小正文" disabled={size<=14} onClick={()=>set(size-1)}><Minus size={14}/></button>
    <output aria-label="字号">{size}</output>
    <button aria-label="放大正文" title="放大正文" disabled={size>=21} onClick={()=>set(size+1)}><Plus size={14}/></button>
    <button aria-label="恢复默认字号" title="恢复默认字号" disabled={size===16} onClick={()=>set(16)}><RotateCcw size={14}/></button>
  </div>;
  return {style,tools};
}
