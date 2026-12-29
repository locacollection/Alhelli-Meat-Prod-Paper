// One image-processing task at a time on low-memory Android devices. Manual
// retries queued during a sheet run execute before the next sheet begins.
let tail:Promise<unknown>=Promise.resolve();
export function scanTask<T>(work:()=>Promise<T>):Promise<T>{
  const next=tail.then(work);
  tail=next.catch(()=>undefined);
  return next;
}
