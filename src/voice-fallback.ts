export function renderVoice(text:string):Promise<HTMLAudioElement>{
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL(`${import.meta.env.BASE_URL}voice-worker.js`,location.href),{type:'module'});
  const close=()=>{clearTimeout(timer);worker.terminate();};
  const timer=setTimeout(()=>{close();reject(new Error('Temps de síntesi excedit'));},15000);
  worker.onerror=()=>{close();reject(new Error('Error de síntesi'));};
  worker.onmessage=({data})=>{
   close();if(!(data instanceof ArrayBuffer)||data.byteLength<44){reject(new Error('Àudio buit'));return;}
   const audio=new Audio();
   // Blob as a data URL avoids leaked object URLs when a message is cancelled.
   const reader=new FileReader();reader.onerror=()=>reject(reader.error);
   reader.onload=()=>{audio.src=String(reader.result);resolve(audio);};
   reader.readAsDataURL(new Blob([data],{type:'audio/wav'}));
  };
  worker.postMessage(text);
 });
}
