const quantityFormat = new Intl.NumberFormat('vi-VN',{minimumFractionDigits:1,maximumFractionDigits:3});
export const stockQuantity = (value:string | number) => quantityFormat.format(Number(value));
const qtyPattern = /^\d{1,11}(\.\d{1,3})?$/;
const scaledMilliunits = (value:string) => {
  const [whole,fraction='']=value.split('.');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
};
const formatMilliunits = (delta:bigint) => {
  const absolute=delta<0n?-delta:delta;
  return `${delta<0n?'-':''}${absolute/1000n}.${(absolute%1000n).toString().padStart(3,'0')}`;
};
export function stockDifference(actual:string,expected:string):string | null {
  if(!qtyPattern.test(actual))return null;
  return formatMilliunits(scaledMilliunits(actual)-scaledMilliunits(expected));
}
export function adjustStock(current:string,delta:string,add:boolean):{value:string;negative:boolean} | null {
  const trimmed=delta.trim();
  if(!qtyPattern.test(trimmed))return null;
  const change=scaledMilliunits(trimmed);
  if(change<=0n)return null;
  const next=add ? scaledMilliunits(current)+change : scaledMilliunits(current)-change;
  return {value:formatMilliunits(next),negative:next<0n};
}
