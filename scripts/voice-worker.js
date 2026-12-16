self.onmessage=async({data})=>{
 try{
  const engine=await ESpeak({locateFile: filename=>new URL(`./engine/${filename}`,self.location.href).href,arguments:['-v','ca','-s','145','-w','/utterance.wav','--',data]});
  const bytes=engine.FS.readFile('/utterance.wav').slice();
  self.postMessage(bytes.buffer,[bytes.buffer]);
 }catch(error){self.postMessage({error:String(error)});}
};
