const quantityFormat = new Intl.NumberFormat('vi-VN',{minimumFractionDigits:1,maximumFractionDigits:3});
export const stockQuantity = (value:string | number) => quantityFormat.format(Number(value));
export function stockDifference(actual:string,expected:string):string | null {
  if(!/^\d{1,11}(\.\d{1,3})?$/.test(actual))return null;
  const scaled=(value:string)=>{const [whole,fraction='']=value.split('.');return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));};
  const delta=scaled(actual)-scaled(expected),absolute=delta<0n?-delta:delta;
  return `${delta<0n?'-':''}${absolute/1000n}.${(absolute%1000n).toString().padStart(3,'0')}`;
}
