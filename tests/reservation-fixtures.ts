/** Keep near-future fixtures inside a Vietnam day even when tests run near midnight. */
export function nearReservationWindow(delayMinutes=20) {
  let start=Math.ceil((Date.now()+delayMinutes*60_000)/60_000)*60_000;
  const day=new Date(start+7*3_600_000).toISOString().slice(0,10);
  let boundary=Date.parse(`${day}T23:59:59+07:00`);
  if (boundary-start<60_000) {start=boundary+1000;boundary+=86_400_000;}
  const duration=Math.min(100*60_000,(boundary-start)/3);
  return {start:new Date(start).toISOString(),end:new Date(start+duration).toISOString(),
    overlap:new Date(start+duration/2).toISOString(),adjacentEnd:new Date(start+2*duration).toISOString()};
}
