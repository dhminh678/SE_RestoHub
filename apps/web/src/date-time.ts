/** Business dates always use Vietnam time, independent of browser locale/timezone. */
const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function parts(value: string) {
  return Object.fromEntries(formatter.formatToParts(new Date(value)).map(({type,value}) => [type,value]));
}
export function dateKey(value: string) {
  const p=parts(value);return `${p.year}-${p.month}-${p.day}`;
}
/** A report period is a calendar date, not a timestamp. */
export function calendarDate(value: string) {
  const [year,month,day]=value.split('-');return `${day}/${month}/${year}`;
}
export const dateOnly=(value:string)=>calendarDate(dateKey(value));
export function timeOnly(value:string) {
  const p=parts(value);return `${p.hour}:${p.minute}`;
}
export const dateTime=(value:string)=>`${dateOnly(value)} ${timeOnly(value)}`;

export function parseDate(value:string):string {
  const match=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (!match) throw new Error('Nhập ngày theo ngày/tháng/năm, ví dụ 2/2/2027');
  const [,day,month,year]=match;
  const key=`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
  const date=new Date(`${key}T00:00:00Z`);
  if (Number(year)<1000 || Number.isNaN(date.getTime()) || date.toISOString().slice(0,10)!==key) {
    throw new Error('Ngày không tồn tại. Hãy kiểm tra ngày, tháng và năm nhuận');
  }
  return key;
}
export function vietnamTimestamp(date:string,time:string):string {
  const key=parseDate(date);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim())) {
    throw new Error('Nhập giờ theo HH:mm (24 giờ), từ 00:00 đến 23:59');
  }
  return new Date(`${key}T${time.trim()}:00+07:00`).toISOString();
}
export function parseDateTime(value:string):string {
  const [date='',time='',...extra]=value.trim().split(/\s+/);
  if (extra.length) throw new Error('Nhập ngày giờ theo dd/mm/yyyy HH:mm');
  return vietnamTimestamp(date,time);
}
export function reservationTimes(date:string,from:string,to:string,original?:{starts_at:string;ends_at:string}) {
  let starts_at=vietnamTimestamp(date,from),ends_at=vietnamTimestamp(date,to);
  // Restore unchanged instants before comparing: an old booking may last less than a minute.
  if (original && dateKey(original.starts_at)===dateKey(original.ends_at)) {
    if (dateKey(starts_at)===dateKey(original.starts_at) && from.trim()===timeOnly(original.starts_at)) starts_at=original.starts_at;
    if (dateKey(ends_at)===dateKey(original.ends_at) && to.trim()===timeOnly(original.ends_at)) ends_at=original.ends_at;
  }
  if (Date.parse(ends_at)<=Date.parse(starts_at)) {
    throw new Error('Đến giờ phải sau Từ giờ trong cùng ngày Việt Nam; không đặt qua ngày');
  }
  return {starts_at,ends_at};
}

export function reservationLabel(start:string,end:string) {
  return dateKey(start)===dateKey(end)
    ? `${dateOnly(start)} · ${timeOnly(start)} – ${timeOnly(end)}`
    : `${dateTime(start)} – ${dateTime(end)} (lịch cũ qua ngày)`;
}
