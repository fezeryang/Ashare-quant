/** Parse only absolute, ascending CNY ranges. Do not convert a return or a date to a price. */
export function priceRange(raw:string):[number,number]|undefined {
  const m=raw.match(/^\s*[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*元?\s*(?:~|～|至|—|–|-)\s*[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*元?\s*(?:[（(][^()（）]+[)）])?\s*$/);
  if(!m)return;
  const low=Number(m[1].replaceAll(',','')), high=Number(m[2].replaceAll(',',''));
  if(low>0&&high>=low&&Number.isFinite(high))return [low,high];
}
export function priceDomain(values:number[]){
  const numbers=values.filter(n=>n>0&&Number.isFinite(n));
  if(!numbers.length)return;
  const low=Math.min(...numbers),high=Math.max(...numbers);
  const pad=Math.max(.01,(high-low)/24,low*.002);
  const min=Math.max(0,low-pad),max=high+pad;
  return {min,max,position:(n:number)=>100*(n-min)/(max-min),
    at:(fraction:number)=>min+Math.max(0,Math.min(1,fraction))*(max-min)};
}
